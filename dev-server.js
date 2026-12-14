/**
 * Dev Preview Server — PHARMA COSMETICS
 * ──────────────────────────────────────
 * Chạy: npm run preview   (hoặc node dev-server.js)
 * Mở:   http://localhost:3000
 *
 * - Parse .bwt (Liquid) bằng LiquidJS + mock data từ preview-mock.js
 * - Watch toàn bộ .bwt, settings_data.json → tự reload browser qua WebSocket
 * - Phục vụ file tĩnh trong assets/ (CSS, JS, ảnh)
 */

const http    = require('http');
const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');
const { Liquid, Tag, evalToken, Tokenizer } = require('liquidjs');
const chokidar   = require('chokidar');
const { WebSocketServer } = require('ws');
const sass       = require('sass');

const ROOT = __dirname;

// ── Load .env vào process.env (2026-08-04) ───────────────────────────────
// Zero-dep parser (không thêm dotenv để giữ deps tối thiểu). Cho phép build:vercel
// và preview inject MOPS_GAS_URL/... vào Liquid render qua process.env.
// Không throw nếu thiếu .env — chỉ log warn để dev không cần .env khi làm UI thuần.
(function loadDotEnv() {
  try {
    var envPath = path.join(ROOT, '.env');
    if (!fs.existsSync(envPath)) return;
    var src = fs.readFileSync(envPath, 'utf8');
    src.split(/\r?\n/).forEach(function(line) {
      var m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) return;
      var key = m[1], val = m[2];
      // Bỏ quotes nếu có
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] == null) process.env[key] = val;
    });
  } catch (e) { console.warn('[dev-server] Không đọc được .env:', e.message); }
})();

const PORT = Number(process.env.PORT) || 3000;
const WS_PORT = Number(process.env.WS_PORT) || 3001;
const IS_STATIC_EXPORT = process.env.STATIC_EXPORT === 'true';
// Vercel set process.env.VERCEL='1' tự động lúc runtime — dùng để tắt hẳn dev
// toolbar (badge live-reload + script kết nối ws://localhost:WS_PORT không hề
// tồn tại trên serverless, gây spam lỗi console vô hạn — xem REOPEN 2026-09-11).
const IS_PROD_SERVER = !!process.env.VERCEL;

// Soi da AI 2026-09-24: giới hạn theo IP cho adapter cloud tùy chọn. Luồng mặc
// định vẫn chạy tại thiết bị, do đó không có ảnh nào đi qua route này.
const skinAnalysisRate = new Map();
async function allowSkinAnalysis(ip) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const kvUrl = process.env.KV_REST_API_URL;
  const kvToken = process.env.KV_REST_API_TOKEN;
  if (kvUrl && kvToken) {
    try {
      const key = `skin-analysis-rate:${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32)}`;
      const script = "redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1]); local n=redis.call('ZCARD', KEYS[1]); if n >= 5 then return 0 end; redis.call('ZADD', KEYS[1], ARGV[2], ARGV[3]); redis.call('EXPIRE', KEYS[1], ARGV[4]); return 1";
      const response = await fetch(kvUrl, {
        method: 'POST', headers: { Authorization: `Bearer ${kvToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(['EVAL', script, '1', key, String(now - windowMs), String(now), `${now}:${crypto.randomBytes(6).toString('hex')}`, '60'])
      });
      if (response.ok) { const result = await response.json(); if (typeof result.result === 'number') return result.result === 1; }
    } catch (_) { /* Trên serverless không được hạ cấp âm thầm sang limiter theo instance. */ }
  }
  // Bộ nhớ tiến trình chỉ dùng trong local preview; trên Vercel mỗi instance có
  // Map riêng nên không thể bảo đảm quota theo IP giữa các lần gọi.
  if (process.env.VERCEL) return null;
  for (const [key, timestamps] of skinAnalysisRate) {
    const active = timestamps.filter((time) => now - time < windowMs);
    if (active.length) skinAnalysisRate.set(key, active);
    else skinAnalysisRate.delete(key);
  }
  if (!skinAnalysisRate.has(ip) && skinAnalysisRate.size >= 5000) return false;
  const recent = (skinAnalysisRate.get(ip) || []).filter((time) => now - time < windowMs);
  if (recent.length >= 5) { skinAnalysisRate.set(ip, recent); return false; }
  recent.push(now); skinAnalysisRate.set(ip, recent);
  return true;
}

function normaliseSkinAnalysis(payload, provider) {
  if (!payload || payload.success === false || typeof payload !== 'object') throw new Error('adapter_invalid_response');
  const source = payload && payload.scores ? payload.scores : payload && payload.data && payload.data.scores ? payload.data.scores : payload && payload.data ? payload.data : payload;
  const keys = ['acne', 'pigmentation', 'wrinkles', 'redness', 'pores'];
  const scores = {};
  keys.forEach((key) => {
    const item = source && source[key];
    if (!item || typeof item !== 'object') throw new Error('adapter_invalid_response');
    const rawValue = item.raw_score != null ? item.raw_score : item.raw;
    const uiValue = item.ui_score != null ? item.ui_score : item.ui;
    const raw = Number(rawValue); const ui = Number(uiValue);
    if (!Number.isFinite(raw) || raw < 0 || raw > 1 || !Number.isFinite(ui) || ui < 50 || ui > 98 || !Number.isInteger(ui)) throw new Error('adapter_invalid_response');
    scores[key] = { raw_score: raw, ui_score: ui, level: String(item.level || '') };
  });
  return { success: true, provider: provider || 'cloud_adapter', scores };
}

// ── Sapo Liquid syntax preprocessor ───────────────────────────────────────
// Sapo dùng một số syntax không chuẩn mà LiquidJS không hỗ trợ.
// Preprocessor này chạy trước khi LiquidJS parse template.
function preprocessBwt(content) {
  // Strip Sapo-specific {% layout 'name' %} — dev-server handles layout routing separately
  // (gồm cả dạng không nháy {% layout none %} của các alternate template AJAX).
  content = content.replace(/\{%-?\s*layout\s+(?:['"][^'"]*['"]|none)\s*-?%\}/g, '');
  // Sapo dùng {%elseif%} thay vì {% elsif %} chuẩn Liquid
  content = content.replace(/\{%-?\s*elseif\b/g, '{%- elsif');
  return content.replace(/(\{%-[\s\S]*?-?%\}|\{\{-[\s\S]*?-?\}\})/g, (match) => {
    return match
      // JS-style logical operators → Liquid keywords
      .replace(/\|\|/g, ' or ')
      .replace(/&&/g,  ' and ')
      // Sapo so sánh boolean dưới dạng string: false == 'false' → false == false
      // LiquidJS dùng strict equality: false !== 'false' → phải chuyển về literal
      .replace(/==\s*'false'/g,  '== false')
      .replace(/==\s*"false"/g,  '== false')
      .replace(/!=\s*'false'/g,  '!= false')
      .replace(/!=\s*"false"/g,  '!= false')
      .replace(/==\s*'true'/g,   '== true')
      .replace(/==\s*"true"/g,   '== true')
      .replace(/!=\s*'true'/g,   '!= true')
      .replace(/!=\s*"true"/g,   '!= true');
  });
}

// ── Custom fs adapter: intercept file reads để preprocess trước khi parse ──
// 2026-10-17: dev-preview/templates/ = template CHỈ để kiểm tra trên preview local (vd blog.truoc-va-sau — trang tổng quan
// ca Trước & Sau). Đặt SAU templates/ nên template thật luôn thắng; build/build:sapo chỉ copy 5 thư mục theme ⇒ không đóng gói.
const DEV_TEMPLATES_DIR = path.join(ROOT, 'dev-preview', 'templates');
const TEMPLATE_DIRS = [
  path.join(ROOT, 'snippets'),
  path.join(ROOT, 'templates'),
  DEV_TEMPLATES_DIR,
  path.join(ROOT, 'layouts'),
  path.join(ROOT, 'assets'),
  // case-insensitive aliases (Windows)
  path.join(ROOT, 'Snippets'),
  path.join(ROOT, 'Templates'),
  path.join(ROOT, 'Layouts'),
  path.join(ROOT, 'Assets'),
];

const liquidFs = {
  sep: path.sep,
  exists(file) {
    return fs.existsSync(file);
  },
  resolve(root, file, ext) {
    const withExt = file.endsWith(ext) ? file : file + ext;
    if (path.isAbsolute(withExt)) return withExt;
    return path.resolve(root, withExt);
  },
  readFile(file) {
    return Promise.resolve(preprocessBwt(fs.readFileSync(file, 'utf8')));
  },
};

// ── LiquidJS engine ────────────────────────────────────────────────────────
const engine = new Liquid({
  root: TEMPLATE_DIRS,
  extname: '.bwt',
  strictFilters: false,
  strictVariables: false,
  relativeReference: false,
  fs: liquidFs,
});

// ── Custom Liquid block tags (Sapo-specific, không có trong LiquidJS core) ──
// paginate: tag đặc trưng của Sapo/Shopify — giới hạn số item/trang và cung cấp
// đối tượng `paginate` (pages, current_page, parts...).
// 18/11/2026: PHÂN TRANG THẬT như Sapo — {% paginate <mảng> by N %}: lấy mảng (search.results, collection.products, blog.articles...),
// cắt đúng trang ?page=N, rồi GHI ĐÈ mảng đó trong scope bằng phần của trang (vòng for bên trong chỉ thấy N phần tử);
// paginate.items = tổng thật, pages/parts có cửa sổ (… như Sapo). Trước đây tag này đổ TOÀN BỘ mảng (trang /search 1.600+ thẻ).
class PaginateTag extends Tag {
  constructor(token, remainTokens, liquid, parser) {
    super(token, remainTokens, liquid);
    this.byExpr = null;
    this.srcPath = null;
    try {
      const m = /^\s*(\S+)\s+by\s+(\S+(?:\.\S+)*)/.exec(token.args);
      if (m) {
        this.srcPath = m[1];
        const tok = new Tokenizer(m[2], liquid.options);
        this.byExpr = tok.readValue();
      }
    } catch (_) { /* ignore — dùng pageSize mặc định 12 */ }

    this.templates = [];
    const stream = parser.parseStream(remainTokens)
      .on('tag:endpaginate', () => stream.stop())
      .on('template', (tpl) => this.templates.push(tpl))
      .on('end', () => { throw new Error(`tag ${token.getText()} not closed`); });
    stream.start();
  }

  *render(ctx, emitter) {
    let pageSize = 12;
    if (this.byExpr) {
      try {
        const val = yield evalToken(this.byExpr, ctx);
        pageSize = parseInt(String(val)) || 12;
      } catch (_) { /* giữ default */ }
    }
    // Mảng nguồn theo đường dẫn (vd search.results / collection.products)
    const path = this.srcPath ? this.srcPath.split('.') : [];
    let arr = null;
    try { arr = path.length ? ctx.get(path) : null; } catch (_) { arr = null; }
    const isArr = Array.isArray(arr);
    const totalItems = isArr ? arr.length : 0;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    let cur = 1;
    try { cur = parseInt(String(ctx.get(['__page']))) || 1; } catch (_) {}
    cur = Math.min(Math.max(1, cur), totalPages);

    // Cửa sổ trang: 1 … cur-2..cur+2 … last
    const shown = new Set([1, totalPages]);
    for (let i = cur - 2; i <= cur + 2; i++) if (i >= 1 && i <= totalPages) shown.add(i);
    const nums = Array.from(shown).sort((x, y) => x - y);
    const parts = [];
    nums.forEach((n, k) => {
      if (k > 0 && n - nums[k - 1] > 1) parts.push({ title: '…', is_link: false, url: '' });
      parts.push({ title: n, is_link: n !== cur, url: '?page=' + n });
    });

    const pag = {
      pages: totalPages,
      current_page: cur,
      page_size: pageSize,
      items: totalItems,
      previous: cur > 1 ? { url: '?page=' + (cur - 1), title: 'Trang trước', is_link: true } : false,
      next: cur < totalPages ? { url: '?page=' + (cur + 1), title: 'Trang sau', is_link: true } : false,
      parts,
    };
    const layer = { paginate: pag };
    if (isArr && path.length >= 2) {
      // ghi đè path[0].path[1]... = phần của trang, giữ nguyên các trường khác (results_count, products_count...)
      const slice = arr.slice((cur - 1) * pageSize, cur * pageSize);
      let parent = null;
      try { parent = ctx.get([path[0]]); } catch (_) {}
      if (parent && typeof parent === 'object') layer[path[0]] = Object.assign({}, parent, { [path[1]]: slice });
    }
    ctx.push(layer);
    yield this.liquid.renderer.renderTemplates(this.templates, ctx, emitter);
    ctx.pop();
  }
}
engine.registerTag('paginate', PaginateTag);

// form: tag Sapo cho biểu mẫu (customer_address, customer_login...). Preview chỉ cần
// passthrough: bọc <form> + bind đối tượng `form` (từ arg thứ 2 nếu có, vd address).
class FormTag extends Tag {
  constructor(token, remainTokens, liquid, parser) {
    super(token, remainTokens, liquid);
    this.objExpr = null;
    try {
      const parts = token.args.split(',');
      if (parts.length > 1) {
        const tok = new Tokenizer(parts.slice(1).join(',').trim(), liquid.options);
        this.objExpr = tok.readValue();
      }
    } catch (_) { /* không có arg thứ 2 → form rỗng */ }
    this.templates = [];
    const stream = parser.parseStream(remainTokens)
      .on('tag:endform', () => stream.stop())
      .on('template', (tpl) => this.templates.push(tpl))
      .on('end', () => { throw new Error(`tag ${token.getText()} not closed`); });
    stream.start();
  }
  *render(ctx, emitter) {
    let formObj = {};
    if (this.objExpr) {
      try { formObj = (yield evalToken(this.objExpr, ctx)) || {}; } catch (_) { formObj = {}; }
    }
    emitter.write('<form accept-charset="UTF-8" class="preview-form" method="post">');
    ctx.push({ form: formObj });
    yield this.liquid.renderer.renderTemplates(this.templates, ctx, emitter);
    ctx.pop();
    emitter.write('</form>');
  }
}
engine.registerTag('form', FormTag);

// ── Custom Liquid filters (Sapo-specific) ──────────────────────────────────
engine.registerFilter('img_tag', (url, alt) => {
  if (!url) return '';
  return `<img src="${url}" alt="${alt || ''}">`;
});
engine.registerFilter('asset_url', (src) => {
  if (!src) return '';
  // Trả về route nội bộ /assets/<file>
  return `/assets/${src}`;
});

engine.registerFilter('img_url', (src, size) => {
  // Sapo img objects ({ src, alt }) hoặc string URL — xử lý cả hai
  const url = src && typeof src === 'object' ? (src.src || '') : (src || '');
  // L03c1 (09/11/2026): mô phỏng CDN Sapo — ảnh bizweb.dktcdn.net/100/… kèm cỡ chuẩn Sapo ⇒ …/thumb/<cỡ>/100/… như img_url
  // thật (trước đây trả nguyên ảnh gốc 2000px vào ô 181px). Đã đo CDN (ui-loop/checks/L03c1-cdn.mjs): 10 cỡ dưới đây trả 200
  // cho products/collections/theme_temp/files; 'master', '480x480' trả 404 ⇒ giữ nguyên URL. Không cỡ / URL đã có /thumb/ ⇒ giữ nguyên.
  const SAPO_SIZES = ['pico', 'icon', 'thumb', 'small', 'compact', 'medium', 'large', 'grande', '1024x1024', '2048x2048'];
  if (url && SAPO_SIZES.includes(size)) {
    const m = /^((?:https?:)?\/\/bizweb\.dktcdn\.net\/)(100\/.*)$/.exec(url);
    if (m) return `${m[1]}thumb/${size}/${m[2]}`;
  }
  if (!url || url.startsWith('http')) return url;
  // Placeholder cho ảnh CDN (asset local, relative path)
  const dim = typeof size === 'string' && size.includes('x')
    ? size
    : '400x400';
  return `https://placehold.co/${dim}/e8f5e9/3cb371?text=img`;
});

// 2026-10-16: money / money_with_currency theo store.money_format như Sapo (cùng nguồn với Bizweb.formatMoney phía JS)
// ⇒ giá in bằng Liquid và giá giỏ hàng dựng lại bằng JS giống hệt nhau.
function sapoFormatMoney(price, format) {
  if (price == null || price === '') return '';
  const n = Number(price);
  const group = (v, dec, th, ds) => {
    const [i, d] = Math.abs(v).toFixed(dec).split('.');
    return (v < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, th) + (d ? ds + d : '');
  };
  return String(format || '{{amount_no_decimals_with_comma_separator}} ₫').replace(/\{\{\s*(\w+)\s*\}\}/, (m, key) => ({
    amount: group(n, 2, ',', '.'),
    amount_no_decimals: group(n, 0, ',', '.'),
    amount_with_comma_separator: group(n, 2, '.', ','),
    amount_no_decimals_with_comma_separator: group(n, 0, '.', ',')
  }[key] || group(n, 0, '.', ',')));
}
const sapoStore = require('./data/store').store;
engine.registerFilter('money', (price) => sapoFormatMoney(price, sapoStore.money_format));
engine.registerFilter('money_with_currency', (price) => sapoFormatMoney(price, sapoStore.money_with_currency_format));

engine.registerFilter('stylesheet_tag', (url) => {
  if (!url) return '';
  return `<link rel="stylesheet" href="${url}">`;
});

engine.registerFilter('script_tag', (url) => {
  if (!url) return '';
  return `<script src="${url}"></script>`;
});

engine.registerFilter('url_encode',   (v) => encodeURIComponent(String(v || '')));
engine.registerFilter('url_decode',   (v) => decodeURIComponent(String(v || '')));
engine.registerFilter('strip_html',   (v) => String(v || '').replace(/<[^>]+>/g, ''));
engine.registerFilter('escape',       (v) => String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'));
engine.registerFilter('link_to',      (v, url) => `<a href="${url}">${v}</a>`);
engine.registerFilter('link_to_vendor', (v) => {
  const name = String(v || '');
  return `<a href="/collections/vendors?q=${encodeURIComponent(name)}" title="${name}">${name}</a>`;
});
engine.registerFilter('link_to_type', (v) => {
  const name = String(v || '');
  return `<a href="/collections/types?q=${encodeURIComponent(name)}" title="${name}">${name}</a>`;
});
// 2026-10-14: hiểu định dạng .NET của Sapo (yyyy MM dd HH mm ss) — trang tổng tin tức sắp xếp bài theo
// khoá 'yyyyMMddHHmmss', trả mỗi ngày vi-VN thì preview xếp sai thứ tự.
engine.registerFilter('date',         (v, fmt) => {
  try {
    const d = new Date(v);
    if (isNaN(d)) return String(v || '');
    if (!fmt || !/yyyy|MM|dd|HH|mm|ss/.test(fmt)) return d.toLocaleDateString('vi-VN');
    const p = (n) => String(n).padStart(2, '0');
    const map = { yyyy: d.getFullYear(), MM: p(d.getMonth() + 1), dd: p(d.getDate()), HH: p(d.getHours()), mm: p(d.getMinutes()), ss: p(d.getSeconds()) };
    return fmt.replace(/yyyy|MM|dd|HH|mm|ss/g, (t) => map[t]);
  } catch { return String(v || ''); }
});
engine.registerFilter('json', (v) => JSON.stringify(v));
const toAlias = (v) => String(v || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/đ/gi, 'd')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');
engine.registerFilter('alias', toAlias);
// 2026-10-12: Sapo có `handleize` (cùng kết quả alias) — thiếu thì LiquidJS trả nguyên chuỗi có dấu cách, bộ lọc
// chủ đề ở blog.video.bwt (token tách bằng dấu cách) không khớp trên preview.
engine.registerFilter('handleize', toAlias);

// ── Load mock context (reload khi settings thay đổi) ──────────────────────
let mockModule = null;
function loadMock() {
  // Xóa cache preview-mock + TẤT CẢ module trong data/ (nested require)
  // để khi sửa data/*.js hoặc settings-demo.js là reload được, không cần restart.
  const dataDir = path.join(ROOT, 'data');
  Object.keys(require.cache).forEach((key) => {
    if (key === require.resolve('./preview-mock') || key.startsWith(dataDir)) {
      delete require.cache[key];
    }
  });
  mockModule = require('./preview-mock');

  // Zero-Wait Path (2026-08-10): env vars override settings — cho phép build:vercel + local preview
  // dùng GAS_URL / EDGE_URL từ .env thay vì phải nhồi vào settings_data.json.
  if (mockModule && mockModule.settings) {
    if (process.env.MOPS_GAS_URL || process.env.GAS_URL) {
      mockModule.settings.mops_gas_url = process.env.MOPS_GAS_URL || process.env.GAS_URL;
    }
    if (process.env.MOPS_EDGE_URL) {
      mockModule.settings.mops_edge_url = process.env.MOPS_EDGE_URL;
    }
  }
}
loadMock();

// ── Asset compiler (SCSS .bwt → CSS, JS .bwt → JS) ────────────────────────
// Cache: key = request filename (e.g. "main.scss.css"), value = { content, mime }
const assetCache = new Map();

/**
 * Đánh giá một Liquid expression đơn giản (dùng trong asset SCSS/JS).
 * Hỗ trợ: settings.key, 'string', filters: default, asset_url, upcase, downcase, strip
 */
function evalLiquidExpr(expr, settings) {
  // Tách expression và filter chain: "settings.key | default: '#fff' | upcase"
  const parts = expr.split('|').map(s => s.trim());
  const rawExpr = parts[0];
  const filters = parts.slice(1);

  // Lấy giá trị gốc
  let value;
  if (/^settings\.(\w+)$/.test(rawExpr)) {
    const key = rawExpr.match(/^settings\.(\w+)$/)[1];
    value = settings[key] ?? null;
  } else if (/^['"](.+)['"]$/.test(rawExpr)) {
    value = rawExpr.replace(/^['"]|['"]$/g, '');
  } else {
    value = null;
  }

  // Áp dụng filters
  for (const filter of filters) {
    if (/^default\s*:\s*(.+)$/.test(filter)) {
      const fallbackRaw = filter.match(/^default\s*:\s*(.+)$/)[1].trim();
      if (value === null || value === undefined || value === '') {
        if (/^settings\.(\w+)$/.test(fallbackRaw)) {
          const fbKey = fallbackRaw.match(/^settings\.(\w+)$/)[1];
          value = settings[fbKey] ?? '';
        } else {
          value = fallbackRaw.replace(/^['"]|['"]$/g, '');
        }
      }
    } else if (filter === 'asset_url') {
      value = `/assets/${value}`;
    } else if (filter === 'upcase') {
      value = String(value).toUpperCase();
    } else if (filter === 'downcase') {
      value = String(value).toLowerCase();
    } else if (filter === 'strip') {
      value = String(value).trim();
    }
    // stylesheet_tag / script_tag: ignore in SCSS context (handled separately)
  }

  return value ?? '';
}

/**
 * Thay thế tất cả Liquid output tags {{ ... }} trong SCSS/JS bằng giá trị thực.
 * Sau đó xóa tất cả Liquid block tags {% ... %}.
 */
function replaceLiquidInAsset(src, settings) {
  // Thay tất cả {{ ... }} bằng giá trị đã evaluate
  src = src.replace(/\{\{-?\s*([\s\S]+?)\s*-?\}\}/g, (match, expr) => {
    return String(evalLiquidExpr(expr.trim(), settings));
  });

  // Xóa Liquid block tags: {% if %} {% for %} {% assign %} v.v.
  // (dùng non-greedy, multiline)
  src = src.replace(/\{%-?[\s\S]*?-?%\}/g, '');

  return src;
}

/**
 * Compile một asset file theo tên request (e.g. "main.scss.css").
 * Tìm file .bwt tương ứng, replace Liquid, compile nếu là SCSS.
 */
async function compileAsset(requestedName) {
  if (assetCache.has(requestedName)) return assetCache.get(requestedName);

  const assetsDir = path.join(ROOT, 'assets');
  const settings  = mockModule.settings;

  // ── Tìm file nguồn ────────────────────────────────────────────────────────
  let srcPath = null;
  let mime    = 'text/plain';
  let isScss  = false;

  if (requestedName.endsWith('.scss.css')) {
    // main.scss.css → main.scss.bwt
    const bwtName = requestedName.replace(/\.css$/, '.bwt');
    const candidate = path.join(assetsDir, bwtName);
    if (fs.existsSync(candidate)) { srcPath = candidate; mime = 'text/css'; isScss = true; }

  } else if (requestedName.endsWith('.css')) {
    // File CSS thuần (bootstrap-4-3-min.css, bpr-products-module.css, v.v.)
    const direct = path.join(assetsDir, requestedName);
    if (fs.existsSync(direct)) { srcPath = direct; mime = 'text/css'; }
    // .css.bwt fallback
    else {
      const bwt = path.join(assetsDir, requestedName + '.bwt');
      if (fs.existsSync(bwt)) { srcPath = bwt; mime = 'text/css'; }
    }

  } else if (requestedName.endsWith('.js')) {
    // jquery.js → jquery.js.bwt
    const bwt = path.join(assetsDir, requestedName + '.bwt');
    if (fs.existsSync(bwt)) { srcPath = bwt; mime = 'application/javascript'; }
    else {
      const direct = path.join(assetsDir, requestedName);
      if (fs.existsSync(direct)) { srcPath = direct; mime = 'application/javascript'; }
    }

  } else {
    // File tĩnh: ảnh, font, v.v.
    const direct = path.join(assetsDir, requestedName);
    if (fs.existsSync(direct)) { srcPath = direct; mime = guessMime(requestedName); }
  }

  if (!srcPath) return null;

  // ── Đọc và xử lý ──────────────────────────────────────────────────────────
  const raw = fs.readFileSync(srcPath, 'utf8');

  let content = raw;
  let isBinary = false;

  // Chỉ xử lý text files
  const ext = path.extname(requestedName).toLowerCase();
  if (['.png','.jpg','.jpeg','.gif','.webp','.woff','.woff2','.ttf','.eot'].includes(ext)) {
    isBinary = true;
  }

  // Vendor bundles are already compiled JavaScript. Passing a minified bundle
  // through Liquid corrupts syntax that happens to resemble Liquid output
  // delimiters (for example Vue's production build).
  const isRawVendorAsset = requestedName === 'vue.global.prod.js';
  if (!isBinary && !isRawVendorAsset) {
    // Dùng LiquidJS engine.parseAndRender để xử lý TẤT CẢ Liquid ({% assign %}, loops, v.v.)
    try {
      const ctx = mockModule.getContext('index');
      // Thêm settings trực tiếp vào top-level để {{ settings.xxx }} hoạt động
      content = await engine.parseAndRender(raw, { ...ctx, settings });
    } catch (liqErr) {
      console.warn(`[liquid] ${requestedName}: ${liqErr.message} — fallback to regex`);
      content = replaceLiquidInAsset(raw, settings);
    }

    if (isScss) {
      try {
        const result = sass.compileString(content, {
          style: 'compressed',
          sourceMap: false,
          loadPaths: [assetsDir],
          logger: sass.Logger.silent,
        });
        content = result.css;
      } catch (sassErr) {
        console.error(`[sass] Lỗi compile ${requestedName}:`, sassErr.message);
        content = `/* SASS COMPILE ERROR in ${requestedName}: ${sassErr.message} */`;
      }
    }
  }

  const result = { content: isBinary ? null : content, srcPath, mime, isBinary };
  assetCache.set(requestedName, result);
  console.log(`[asset] compile OK: ${requestedName} (${isScss ? 'SCSS→CSS' : mime})`);
  return result;
}

function guessMime(name) {
  const ext = path.extname(name).toLowerCase();
  return {
    '.css': 'text/css', '.js': 'application/javascript',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.eot': 'application/vnd.ms-fontobject',
    '.json': 'application/json',
  }[ext] || 'text/plain';
}

// ── Dev toolbar injection ──────────────────────────────────────────────────
function devToolbarStyle() {
  return `<style>
  #dev-toolbar {
    position: fixed; bottom: 0; left: 0; right: 0; z-index: 99999;
    background: #1e1e2e; color: #cdd6f4; font-family: monospace;
    font-size: 13px; padding: 6px 16px;
    display: flex; align-items: center; justify-content: space-between;
    border-top: 2px solid #89b4fa;
  }
  #dev-toolbar .status { display: flex; align-items: center; gap: 8px; }
  #dev-toolbar .dot {
    width: 8px; height: 8px; border-radius: 50%; background: #a6e3a1;
    animation: blink 2s infinite;
  }
  #dev-toolbar .dot.error { background: #f38ba8; animation: none; }
  @keyframes blink { 0%,100%{opacity:1} 50%{opacity:.3} }
  /* L02 25/10/2026: CSS cũ của theme đè nền select thành #fff ⇒ chữ #cdd6f4 1,4:1 (axe color-contrast mọi trang) — ép nền tối */
  #dev-toolbar select {
    background: #313244 !important; color: #cdd6f4 !important; border: 1px solid #45475a;
    border-radius: 4px; padding: 2px 6px; font-size: 12px; cursor: pointer;
  }
  #dev-toolbar .tpl-badge {
    background: #313244; padding: 2px 8px; border-radius: 4px;
    color: #89b4fa; font-size: 12px;
  }
  #reload-badge {
    background: #f9e2af; color: #1e1e2e; padding: 2px 10px;
    border-radius: 4px; font-size: 12px; display: none;
  }
  body { padding-bottom: 42px !important; }
  /* 09/11/2026: ẩn / hiện thanh dev — nút «Ẩn», phím Alt+Shift+D, hoặc ?devbar=0 / ?devbar=1 trên URL.
     Trạng thái nhớ ở localStorage 'pc_dev_toolbar_hidden' (mặc định HIỆN ⇒ trình duyệt kiểm tự động không đổi gì). */
  #dev-toolbar .dev-tb-btn {
    background: #313244; color: #cdd6f4; border: 1px solid #45475a; border-radius: 4px;
    padding: 2px 8px; font: inherit; font-size: 12px; cursor: pointer;
  }
  #dev-toolbar .dev-tb-btn:hover { background: #45475a; }
  .dev-toolbar-show {
    position: fixed; left: 8px; bottom: 8px; z-index: 99999; display: none;
    background: #1e1e2e; color: #89b4fa; border: 1px solid #89b4fa; border-radius: 999px;
    padding: 4px 10px; font: 12px monospace; cursor: pointer; opacity: .55;
  }
  .dev-toolbar-show:hover, .dev-toolbar-show:focus-visible { opacity: 1; }
  html.dev-tb-off #dev-toolbar { display: none !important; }
  html.dev-tb-off body { padding-bottom: 0 !important; }
  html.dev-tb-off .dev-toolbar-show { display: block; }
  @media (max-width: 767px) {
    #dev-toolbar { padding: 6px 10px; }
    #dev-toolbar .status, #dev-toolbar .dev-tb-label, #dev-toolbar .tpl-badge { display: none !important; }
    #dev-toolbar > div:last-child { width: 100%; justify-content: space-between; gap: 8px !important; }
    #dev-toolbar select { flex: 1; min-width: 0; }
  }
</style>
<script>
(function () {
  var K = 'pc_dev_toolbar_hidden', q = /[?&]devbar=([01])/.exec(location.search), off;
  try { if (q) localStorage.setItem(K, q[1] === '0' ? '1' : '0'); off = localStorage.getItem(K) !== '0'; } catch (e) { off = !(q && q[1] === '1'); }
  if (off) document.documentElement.classList.add('dev-tb-off');
  window.__devToolbar = function (hide) {
    var h = document.documentElement.classList.toggle('dev-tb-off', hide);
    try { localStorage.setItem(K, h ? '1' : '0'); } catch (e) {}
  };
  document.addEventListener('keydown', function (e) {
    if (e.altKey && e.shiftKey && (e.key === 'D' || e.key === 'd' || e.code === 'KeyD')) { e.preventDefault(); window.__devToolbar(); }
  });
})();
</script>`;
}

function devCuratedGroups() {
  return [
    { label: 'Templates', items: [
      ['index',      'index (Trang chủ)'],
      ['product',    'product (Sản phẩm)'],
      ['collection', 'collection (Danh mục)'],
      ['list_collections', 'list_collections (Tất cả danh mục)'],
      ['cart',       'cart (Giỏ hàng)'],
      ['blog',       'blog (Blog)'],
      ['article',    'article (Bài viết)'],
      ['page',       'page (Trang tĩnh)'],
      ['search',     'search (Tìm kiếm)'],
      ['404',        '404 (Không tìm thấy)'],
      ['account',    'account (Tài khoản)'],
      ['orders',     'orders (Lịch sử đơn hàng)'],
      ['order',      'order (Chi tiết đơn)'],
      ['addresses',  'addresses (Sổ địa chỉ)'],
      ['login',      'login (Đăng nhập)'],
      ['register',   'register (Đăng ký)'],
    ]},
    // 2026-10-13: mục có phần tử thứ 3 = URL thật (mở đúng blog/bài như Sapo chọn template theo dữ liệu), thay vì
    // /?tpl=<tên> — với blog.video/article.video, ?tpl= sẽ lấy nhầm blog mặc định tin-tuc.
    { label: 'Tin tức & Video', items: [
      ['page.tin-tuc',  'Tin tức · Trang tổng (/tin-tuc)',              '/tin-tuc'],
      ['blog',          'Tin tức · 1 danh mục (/blogs/tin-tuc-va-kien-thuc)',        '/blogs/tin-tuc-va-kien-thuc'],
      ['blog',          'Tin tức · 1 danh mục (/blogs/bi-quyet)',       '/blogs/bi-quyet'],
      ['article',       'Bài viết có khối video (Bí Quyết)',            '/blogs/bi-quyet/double-cleansing-rua-mat-2-buoc-sach-sau'],
      ['blog.video',    'Video · Danh mục (/blogs/video)',              '/blogs/video'],
      ['article.video', 'Video · Trang xem video',                      '/blogs/video/3-sai-lam-nghiem-trong-khi-dung-dau-tay-trang-khien-da-bi-mun'],
    ]},
    { label: 'Trang mới (Figma)', items: [
      ['page.thuong-hieu',   'Tất cả thương hiệu (/thuong-hieu)'],
      ['page.chuyen-gia',    'Trang chuyên gia'],
      ['page.loyalty',       'Loyalty Rewards'],
      ['page.ai-skin-quiz',  'AI Skin Quiz'],
      ['page.dat_lich_tu_van','Đặt lịch khám (+ FAQ)'],
      ['page.seo-directory', 'SEO Directory'],
      ['blog.instagram-feed', 'Blog · Instagram Feed (Mobile/Tablet)'],
      ['article', 'Article Detail'],
    ]},
  ];
}

// 2026-10-14: toolbar + trang /__pages liệt kê ĐỦ mọi trang preview — tự quét templates/ (kể cả customers/) nên thêm
// template mới không cần sửa tay danh sách; cộng thêm trang nội dung, danh mục, sản phẩm, blog & bài viết từ data mock.
function listTemplateFiles() {
  const out = [];
  const walk = (dir, prefix) => {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
      if (d.isDirectory()) walk(path.join(dir, d.name), prefix + d.name + '/');
      else if (d.name.endsWith('.bwt')) out.push(prefix + d.name.replace(/\.bwt$/, ''));
    });
  };
  walk(path.join(ROOT, 'templates'), '');
  walk(DEV_TEMPLATES_DIR, '');
  return out.sort();
}
function devTemplateUrl(tpl) {
  const name = tpl.replace(/^customers\//, '');
  if (name === 'index') return '/';
  const slug = Object.keys(PAGE_HANDLE_MAP).find((k) => PAGE_HANDLE_MAP[k] === name);
  if (slug) return '/' + slug;
  return '/?tpl=' + encodeURIComponent(name);
}
function devAllPageGroups() {
  const tplItems = listTemplateFiles().map((t) => {
    const name = t.replace(/^customers\//, '');
    const isData = /^search\.(data|data_list|quizjson|smartjson|smartjsonar|productsame)$|^collection\.ajaxload2?$/.test(name);
    return [name, t + (isData ? ' — dữ liệu AJAX/JSON' : ''), devTemplateUrl(t)];
  });
  const pageItems = Object.keys(PAGE_HANDLE_MAP).sort().map((slug) => [PAGE_HANDLE_MAP[slug], '/' + slug, '/' + slug]);
  const cols = Object.entries(mockModule.collectionsData || {}).map(([h, c]) => ['collection', c.title || c.name || h, '/collections/' + h]);
  const prods = Object.entries(mockModule.byAlias || {}).map(([a, p]) => ['product', p.name || p.title || a, '/products/' + a]);
  // blogsObj tự sinh blog rỗng cho mọi chuỗi trong settings ⇒ chỉ lấy blog có bài.
  const blogs = Object.values(mockModule.blogsObj || {}).filter((b) => (b.articles || []).length);
  const blogItems = blogs.map((b) => ['blog' + (b.template_suffix ? '.' + b.template_suffix : ''), (b.title || b.handle) + ' (' + b.articles.length + ' bài)', '/blogs/' + b.handle]);
  const groups = [
    { label: 'Tất cả templates (' + tplItems.length + ')', items: tplItems },
    { label: 'Trang nội dung (' + pageItems.length + ')', items: pageItems },
    { label: 'Danh mục sản phẩm (' + cols.length + ')', items: cols },
    { label: 'Sản phẩm (' + prods.length + ')', items: prods },
    { label: 'Danh mục bài viết (' + blogItems.length + ')', items: blogItems },
  ];
  blogs.forEach((b) => groups.push({
    label: 'Bài viết · ' + (b.title || b.handle) + ' (' + b.articles.length + ')',
    items: b.articles.map((a) => ['article' + (a.template_suffix ? '.' + a.template_suffix : ''), a.title, a.url || ('/blogs/' + b.handle + '/' + a.handle)]),
  }));
  return groups;
}
function devAllPagesHtml() {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shortcuts = { label: 'Lối tắt (như toolbar)', items: devCuratedGroups().flatMap((g) => g.items.map(([v, l, u]) => [v, g.label + ' · ' + l, u || devTemplateUrl(v)])) };
  const groups = [shortcuts].concat(devAllPageGroups());
  const total = groups.slice(1).reduce((n, g) => n + g.items.length, 0);
  const body = groups.map((g) => `<details open><summary>${esc(g.label)}</summary><ul>${g.items.map(([t, l, u]) =>
    `<li data-q="${esc((l + ' ' + u + ' ' + t).toLowerCase())}"><a href="${esc(u)}">${esc(l)}</a><code>${esc(u)}</code><span>${esc(t)}</span></li>`).join('')}</ul></details>`).join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tất cả trang preview</title>
<style>body{margin:0;background:#1e1e2e;color:#cdd6f4;font:14px/1.5 system-ui,sans-serif}main{max-width:1100px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:20px;margin:0 0 4px}p{color:#a6adc8;margin:0 0 14px}p a{color:#89b4fa}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:6px;border:1px solid #45475a;background:#313244;color:#cdd6f4;font-size:15px;position:sticky;top:8px;z-index:1}
details{margin-top:14px;background:#181825;border-radius:8px;padding:6px 12px}summary{cursor:pointer;font-weight:600;color:#89b4fa;padding:6px 0}
ul{list-style:none;margin:0;padding:0}li{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) 170px;gap:12px;padding:5px 0;border-top:1px solid #313244;align-items:baseline}
li a{color:#f5e0dc;text-decoration:none;overflow-wrap:anywhere}li a:hover{color:#a6e3a1;text-decoration:underline}code{color:#a6adc8;font-size:12px;overflow-wrap:anywhere}li span{color:#6c7086;font-size:12px}[hidden]{display:none!important}
@media(max-width:700px){li{grid-template-columns:1fr}li span{display:none}}</style></head><body><main>
<h1>Tất cả trang preview <small style="color:#6c7086">(${total} trang)</small></h1><p><a href="/">← Trang chủ</a> · gõ để lọc theo tên, URL hoặc template.</p>
<input id="q" type="search" placeholder="Lọc… vd: video, tin-tuc, page.loyalty" autofocus>${body}
<script>document.getElementById('q').addEventListener('input',function(){var q=this.value.trim().toLowerCase();document.querySelectorAll('li').forEach(function(li){li.hidden=!!q&&li.getAttribute('data-q').indexOf(q)<0});document.querySelectorAll('details').forEach(function(d){d.hidden=!d.querySelector('li:not([hidden])')})});</script>
</main></body></html>`;
}

function devToolbarHtml(tpl) {
  const groups = devCuratedGroups();
  // Template chưa có trong lối tắt ⇒ tự thêm vào nhóm riêng (không sót template nào).
  const covered = new Set(groups.flatMap((g) => g.items.map(([v]) => v)));
  const extra = listTemplateFiles().map((t) => t.replace(/^customers\//, '')).filter((t) => !covered.has(t));
  if (extra.length) groups.push({ label: 'Templates khác (tự quét)', items: extra.map((t) => [t, t, devTemplateUrl(t)]) });
  const options = groups.map(({ label, items }) =>
    `<optgroup label="${label}">${items.map(([v, l, u]) =>
      `<option value="${v}"${u ? ` data-url="${u}"` : ''}${tpl===v?' selected':''}>${l}</option>`).join('')}</optgroup>`
  ).join('');
  return `<!-- ░░ DEV TOOLBAR ░░ -->
<div id="dev-toolbar">
  <div class="status">
    <div class="dot" id="ws-dot"></div>
    <span id="ws-label">Đang kết nối...</span>
    <span id="reload-badge">🔄 Đã reload</span>
  </div>
  <div style="display:flex;align-items:center;gap:12px;">
    <span class="dev-tb-label">Template:</span>
    <select id="tpl-select" onchange="var o=this.options[this.selectedIndex],v=this.value;location.href=(o.getAttribute('data-url')||'/?tpl='+v)">${options}</select>
    <a class="tpl-badge" href="/__pages" style="text-decoration:none">📋 Tất cả trang</a>
    <span class="tpl-badge">localhost:${PORT}</span>
    <button type="button" class="dev-tb-btn" onclick="__devToolbar(true)" title="Ẩn thanh dev (Alt+Shift+D)">✕ Ẩn</button>
  </div>
</div>
<button type="button" class="dev-toolbar-show" onclick="__devToolbar(false)" title="Hiện thanh dev (Alt+Shift+D)">DEV ▲</button>
<script>
/* Nhiều mục chung 1 template (vd blog) ⇒ chọn đúng mục theo URL đang xem. */
(function () {
  var sel = document.getElementById('tpl-select'); if (!sel) return;
  for (var i = 0; i < sel.options.length; i++) {
    if (sel.options[i].getAttribute('data-url') === location.pathname) { sel.selectedIndex = i; break; }
  }
})();
</script>
<script>
(function() {
  const dot   = document.getElementById('ws-dot');
  const label = document.getElementById('ws-label');
  const badge = document.getElementById('reload-badge');
  function connect() {
    const ws = new WebSocket('ws://localhost:${WS_PORT}');
    ws.onopen = () => { dot.classList.remove('error'); label.textContent = 'Live — đang watch .bwt'; };
    ws.onmessage = (e) => {
      if (e.data === 'reload') { badge.style.display = 'inline'; setTimeout(() => location.reload(), 150); }
      if (e.data === 'error')  { dot.classList.add('error'); label.textContent = 'Lỗi render — xem console terminal'; }
    };
    ws.onclose = () => { dot.classList.add('error'); label.textContent = 'Mất kết nối — đang thử lại...'; setTimeout(connect, 2000); };
  }
  connect();
})();
</script>
<script>
/* ── DEV PREVIEW: Bypass lazyBlockProduct IntersectionObserver ──────────────
   lazyBlockProduct (assets/index.js) renders products only when the section
   scrolls into view. In dev preview we inject them immediately instead.
   This script runs after index.js defines lazyBlockProduct but before
   $(document).ready() callbacks fire — so the override takes effect. */
(function() {
  function devInject(sectionName, callback) {
    var sectionEl = document.querySelector('.' + sectionName);
    if (!sectionEl) return;
    var tmplEl = document.querySelector('script[data-template="' + sectionName + '"]');
    var containerEl = sectionEl.querySelector('[data-section="' + sectionName + '"]');
    if (tmplEl && containerEl) {
      containerEl.innerHTML = tmplEl.innerHTML;
    }
    if (typeof callback === 'function') {
      try { callback(); } catch (e) { console.warn('[dev] callback error in ' + sectionName + ':', e.message); }
    }
  }

  // Override global lazyBlockProduct before $(document).ready() callbacks fire
  window.lazyBlockProduct = function(sectionName, rootMargin, callback) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() { devInject(sectionName, callback); });
    } else {
      devInject(sectionName, callback);
    }
  };

  // Fallback: after full load, force-inject any section still showing skeleton items.
  // REOPEN 2026-09-11: đây gần như LUÔN LÀ đường chạy thật (không phải fallback hiếm gặp) —
  // assets/index.js được nạp với defer, nên function lazyBlockProduct(){} khai báo global
  // của nó chạy SAU script override này (override chạy inline ngay khi parse, defer chạy
  // ngay trước DOMContentLoaded) và ghi đè lại window.lazyBlockProduct = bản thật (dùng
  // IntersectionObserver thật, không bao giờ tự kích hoạt khi preview không scroll) trước khi
  // section kịp gọi. Vì nhánh devInject() phía trên gần như không bao giờ chạy được, khối
  // fallback này phải tự re-init Swiper sau khi bơm HTML — nếu không, slide có trong DOM
  // nhưng Swiper chưa từng init nên layout sụp (không có transform/flex, trông như trống rỗng).
  window.addEventListener('load', function() {
    document.querySelectorAll('script[type="text/x-custom-template"][data-template]').forEach(function(tmplEl) {
      var sn = tmplEl.getAttribute('data-template');
      var sectionEl = document.querySelector('.' + sn);
      if (!sectionEl) return;
      var containerEl = sectionEl.querySelector('[data-section="' + sn + '"]');
      if (containerEl && containerEl.querySelector('.item_null')) {
        containerEl.innerHTML = tmplEl.innerHTML;
        console.log('[dev] force-injected:', sn);
        if (typeof Swiper !== 'undefined') {
          sectionEl.querySelectorAll('.swiper-container, .swiper').forEach(function(swiperEl) {
            if (swiperEl.swiper) return;
            try {
              new Swiper(swiperEl, {
                slidesPerView: 2,
                spaceBetween: 16,
                observer: true,
                observeParents: true,
                navigation: {
                  nextEl: swiperEl.querySelector('[class*="__next"], .swiper-button-next'),
                  prevEl: swiperEl.querySelector('[class*="__prev"], .swiper-button-prev'),
                },
                pagination: {
                  el: swiperEl.querySelector('[class*="__pagination"], .swiper-pagination'),
                  clickable: true,
                },
                breakpoints: {
                  480: { slidesPerView: 2, spaceBetween: 12 },
                  768: { slidesPerView: 3, spaceBetween: 16 },
                  993: { slidesPerView: 4, spaceBetween: 20 },
                },
              });
            } catch (e) { console.warn('[dev] swiper re-init failed for ' + sn + ':', e.message); }
          });
        }
      }
    });
  });
})();
</script>`;
}

// ── DEV ONLY: Fake app block — Most Viewed Products ───────────────────────
function devMostViewHtml() {
  const products = [
    {
      href: '/azelderm-20-krem-azelaic-aicd-30g-kem-tri-mun',
      img: 'https://bizweb.dktcdn.net/thumb/large/100/415/053/products/thiet-ke-chua-co-ten-2024-11-25t145955-840.png?v=1773033389693',
      alt: 'AZELDERM 20% KREM AZELAIC AICD 30g',
      name: 'AZELDERM 20% KREM AZELAIC AICD 30g / KEM TRỊ MỤN, LÀM SÁNG VÀ ĐỀU MÀU DA',
      price: '576.000₫', oldPrice: '985.000₫', variantId: '129663001',
    },
    {
      href: '/tretinoin-cream-usp-padagis-giai-phap-chuyen-sau-cho-mun-tham-lao-hoa-da',
      img: 'https://bizweb.dktcdn.net/thumb/large/100/415/053/products/09t84cartontube.png?v=1777434418733',
      alt: 'TRETINOIN CREAM, USP PADAGIS',
      name: 'TRETINOIN CREAM, USP PADAGIS: Giải Pháp Chuyên Sâu Cho Mụn, Thâm & Lão Hóa Da',
      price: '1.690.000₫', oldPrice: null, viewOnly: true,
    },
    {
      href: '/clascon-cream-clascoterone-1-dot-pha-moi-trong-dieu-tri-mun-noi-tiet-giam-nhon',
      img: 'https://bizweb.dktcdn.net/thumb/large/100/415/053/products/kho-ng-co-tie-u-de-1-55183c59-e375-4b63-9ed4-74d4a5b36bda.jpg?v=1773033411343',
      alt: 'CLASCON CREAM (CLASCOTERONE 1%)',
      name: 'CLASCON CREAM (CLASCOTERONE 1%): Đột Phá Mới Trong Điều Trị Mụn Nội Tiết & Giảm Nhờn',
      price: '750.000₫', oldPrice: '980.000₫', variantId: '180270618',
    },
    {
      href: '/sensilis-azelaic-peel-dung-dich-dieu-tiet-ba-nhon-giam-do-va-lam-mo-tham-cho-da-nhay-cam',
      img: 'https://bizweb.dktcdn.net/thumb/large/100/415/053/products/z7622714336177-f05693ac0e7450b1f054a920354c6fa0.jpg?v=1773563205580',
      alt: 'Sensilis Azelaic [Peel]',
      name: 'Sensilis Azelaic [Peel]: Dung Dịch Điều Tiết Bã Nhờn, Giảm Đỏ Và Làm Mờ Thâm Cho Da Nhạy Cảm',
      price: '780.000₫', oldPrice: null, variantId: '194806419',
    },
  ];

  const slides = products.map(p => `
    <div class="most-view-product-element swiper-slide" style="width:280px;margin-right:20px;">
      <a href="${p.href}">
        <div class="most-view-product-img">
          <img src="${p.img}" alt="${p.alt}" loading="lazy">
        </div>
        <div class="most-view-product-content" style="min-height:60px;height:auto">
          <div class="most-view-product-name" style="max-height:-webkit-fill-available">
            <p>${p.name}</p>
          </div>
          <div class="most-view-product-price">
            <span class="money" style="color:#33cc00">${p.price}</span>
            ${p.oldPrice ? `<span class="money most-view-product-oldprice">${p.oldPrice}</span>` : ''}
          </div>
        </div>
      </a>
      <div class="most-view-product-action">
        ${p.viewOnly
          ? `<a class="most-view-btn most-view-btn-cart" href="${p.href}" style="background-color:#fff;color:#000;">Xem sản phẩm</a>`
          : `<form class="most-view-product-to-cart" action="/cart/add" method="post">
              <input type="hidden" name="variantId" value="${p.variantId}">
              <button class="most-view-btn most-view-btn-cart" type="submit" style="background-color:#fff;color:#000;">Mua hàng</button>
            </form>`
        }
      </div>
    </div>`).join('');

  return `<!-- ░░ DEV FAKE: ab-most-view-product-module ░░ -->
<div class="ab-most-view-product-module">
  <div class="most-view-module" style="background-color:#f9f9f9;">
    <input class="most-view-slides-per-view" type="hidden" value="4">
    <div class="most-view-module-heading">
      <div class="most-view-module-pager">
        <button class="most-view-btn most-view-btn-pager most-view-btn-pager-prev most-view-btn-prev-0">&lt;</button>
        <button class="most-view-btn most-view-btn-pager most-view-btn-pager-next most-view-btn-next-0" style="margin-left:3px;">&gt;</button>
      </div>
      <div class="most-view-module-title" style="color:#ff0000;font-size:18px;text-align:left;font-weight:normal;font-style:normal;">
        Sản phẩm xem nhiều nhất
      </div>
    </div>
    <div class="most-view-module-body swiper-container instance-0">
      <div class="most-view-module-products-slide swiper-wrapper">${slides}</div>
    </div>
  </div>
</div>`;
}

// ── Customer templates resolve to templates/customers/<name>.bwt ──────────
const CUSTOMER_TEMPLATES = new Set([
  'account', 'addresses', 'login', 'register',
  'orders', 'order', 'change_password', 'reset_password',
]);
function resolveTemplatePath(tpl) {
  // Đã có prefix → giữ nguyên
  if (tpl.includes('/')) return tpl;
  // Tên customer template không prefix → thêm 'customers/'
  if (CUSTOMER_TEMPLATES.has(tpl)) return `customers/${tpl}`;
  return tpl;
}

// ── Pretty-URL router (REOPEN 2026-09-11) ───────────────────────────────────
// Trước đây dev-server.js CHỈ render qua `/?tpl=<name>` (toolbar) — mọi
// đường dẫn thật mà template tự sinh ra (href="/cart", href="/blogs/...",
// href="{{ product.url }}" = "/<alias>", href="/search?query=...") đều rơi
// vào nhánh 404 cuối handler. Bấm link trên preview vì vậy đổi URL nhưng
// không render trang mới — đúng bug người dùng báo cáo sau khi review bản
// deploy Vercel. resolvePrettyPath ánh xạ các path Sapo thật sang đúng
// {tpl, routeParams} để renderFullPage dùng lại nguyên logic hiện có.
const PAGE_HANDLE_MAP = {
  'about-us':                   'page.about', // 04/11/2026: Trang /about-us trên Sapo gán giao diện page.about (đối soát site đang chạy)
  // T-138 (2026-09-12): /gioi-thieu là link "Giới thiệu" THẬT trên menu chân trang, nhưng trước
  // đây không có trong bảng này nên rơi xuống nhánh collection placeholder → hiện ra lưới sản
  // phẩm thay vì trang giới thiệu (đã đo: HTML trả về chứa "layout-collection"). Trỏ về đúng
  // template page.about-us, cùng cách đã làm cho alias /kham-da-ai ở T-113.
  'gioi-thieu':                 'page.about-us',
  'ai-skin-quiz':                'page.ai-skin-quiz',
  'ai-skin-quiz-results':        'page.ai-skin-quiz-results',
  'chat-ai':                     'page.chat', // 21/11/2026: trang chat toàn năng nhúng iframe (layout 'chat')
  'kham-da-ai':                  'page.ai-skin-quiz', // alias tiếng Việt (T-113) — cùng 1 template, tránh 404 khi vào thẳng /kham-da-ai
  'soi-da':                      'page.ai-skin-quiz', // Soi da AI 2026-09-24: alias mở sẵn tab camera ở client.
  'thuong-hieu':                 'page.thuong-hieu',  // 19/11/2026: Trang nội dung Tất cả thương hiệu từ menu Sapo
  'tat-ca-thuong-hieu':          'page.thuong-hieu',
  'hoat-chat':                   'page.hoat-chat',    // 20/11/2026: Trang nội dung Thư viện hoạt chất từ menu Sapo
  'tat-ca-hoat-chat':            'page.hoat-chat',
  'chuyen-gia':                  'page.chuyen-gia',
  'chuyen-gia-detail':           'page.chuyen-gia-detail',
  // T-148 (2026-09-13): DEF-BK-02 — link "Chính sách bảo mật" ở form đặt lịch trỏ tới handle này
  // nhưng trang chưa từng tồn tại (404 thật trên production). "/chinh-sach" hiện có là trang
  // "Chính sách đổi trả" (khác nội dung), không dùng thay được.
  'chinh-sach-bao-mat':          'page.chinh-sach-bao-mat',
  'dat-lich-tu-van':             'page.dat_lich_tu_van',
  'loyalty':                     'page.loyalty',
  'seo-directory':               'page.seo-directory',
  'spa-services':                'page.spa-services',
  'tin-tuc':                     'page.tin-tuc', // 2026-10-13: trang tổng tin tức (mọi danh mục bài viết)
  'ui-kit':                      'page.ui-kit', // 14/11/2026: trang kiểm tra tuỳ chỉnh màu / nút / thẻ (100% class Tailwind)
  // 2026-10-17: alias Trang nội dung THẬT trên Sapo (đối soát sitemap_pages + vân tay giao diện) — vào đúng URL Sapo ở local.
  'chuyen-gia-1':                  'page.chuyen-gia',
};

// Tập hợp tất cả slug 1-segment mà chính menu điều hướng của site (data/
// navigation.js, mọi linklist + link con) trỏ tới — tính 1 lần, cache lại.
let _knownNavSlugsCache = null;
function getKnownNavSlugs() {
  if (_knownNavSlugsCache) return _knownNavSlugsCache;
  const slugs = new Set();
  const visit = (link) => {
    if (link && typeof link.url === 'string') {
      const seg = link.url.replace(/^\/+|\/+$/g, '');
      if (seg && !seg.includes('/')) slugs.add(seg);
    }
    (link?.links || []).forEach(visit);
  };
  Object.values(mockModule.linklistsObj || {}).forEach((ll) => (ll.links || []).forEach(visit));
  _knownNavSlugsCache = slugs;
  return slugs;
}

// 2026-10-17: Sapo cho chọn giao diện riêng từng sản phẩm (template_suffix, vd 'lieu-trinh' ⇒ templates/product.lieu-trinh.bwt).
function productTpl(alias) {
  const p = mockModule.byAlias[alias];
  const sfx = p && p.template_suffix;
  return sfx && fs.existsSync(path.join(ROOT, 'templates', 'product.' + sfx + '.bwt')) ? 'product.' + sfx : 'product';
}

function resolvePrettyPath(pathname, searchParams) {
  const parts = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (parts.length === 0) return null; // '/' đã xử lý riêng ở caller

  // /cart
  if (parts.length === 1 && parts[0] === 'cart') return { tpl: 'cart', routeParams: {} };

  // /search?query=...&type=product|article
  if (parts.length === 1 && parts[0] === 'search') {
    return {
      tpl: 'search',
      routeParams: {
        searchQuery: searchParams.get('query') || searchParams.get('q') || '',
        searchType: searchParams.get('type') || 'product',
        searchSort: searchParams.get('sortby') || '',
      },
    };
  }

  // /account, /account/login, /account/register, /account/addresses,
  // /account/orders, /account/orders/:id, /account/logout
  if (parts[0] === 'account') {
    if (parts.length === 1) return { tpl: 'account', routeParams: {} };
    if (parts[1] === 'logout') return { redirect: '/' };
    if (parts.length === 2 && ['login', 'register', 'addresses', 'orders'].includes(parts[1])) {
      return { tpl: parts[1], routeParams: {} };
    }
    if (parts.length === 3 && parts[1] === 'orders') return { tpl: 'order', routeParams: {} };
  }

  // /pages/:handle (hoặc root-level /:handle khi handle khớp PAGE_HANDLE_MAP —
  // codebase dùng lẫn cả 2 kiểu link, hỗ trợ cả 2 tránh vỡ link có sẵn)
  if (parts.length === 2 && parts[0] === 'pages' && PAGE_HANDLE_MAP[parts[1]]) {
    return { tpl: PAGE_HANDLE_MAP[parts[1]], routeParams: {} };
  }
  if (parts.length === 2 && parts[0] === 'pages' && mockModule.realPages && mockModule.realPages[parts[1]]) {
    return { tpl: 'page', routeParams: { pageHandle: parts[1] } };
  }

  // /blogs/:blogHandle và /blogs/:blogHandle/:articleHandle
  // 2026-10-12: Sapo cho chọn giao diện riêng từng blog/bài (blog.video, article.video) — mock khai báo bằng
  // template_suffix trong data/articles.js; chỉ dùng khi file templates/<loại>.<suffix>.bwt có thật.
  if (parts[0] === 'blogs') {
    const withSuffix = (base, suffix) => (suffix && [path.join(ROOT, 'templates'), DEV_TEMPLATES_DIR].some((d) => fs.existsSync(path.join(d, `${base}.${suffix}.bwt`))) ? `${base}.${suffix}` : base);
    const blogData = parts[1] ? (mockModule.blogsObj || {})[parts[1]] : null;
    if (parts.length === 1) return { tpl: 'blog', routeParams: {} };
    // 2026-10-14: blog/bài không có trong dữ liệu mock → 404 như Sapo thật. Trước đây preview-mock lặng lẽ thế bằng
    // bài mặc định (Retinol của tin-tuc) ⇒ gõ handle bài video chưa có trong mock lại ra trang bài thường, dễ tưởng lỗi theme.
    if (parts.length >= 2 && !blogData) return null;
    if (parts.length === 2) return { tpl: withSuffix('blog', blogData && blogData.template_suffix), routeParams: { blogHandle: parts[1] } };
    if (parts.length === 3) {
      // 2026-10-18: bài mock chỉ có url (giống Sapo, không có handle) — so phần cuối url.
      const art = blogData && (blogData.articles || []).find((a) => (a.handle || String(a.url || "").split("/").pop()) === parts[2]);
      if (!art) return null;
      return { tpl: withSuffix('article', art && art.template_suffix), routeParams: { blogHandle: parts[1], articleHandle: parts[2] } };
    }
  }

  // /products/:alias — Sapo thật phục vụ cả /products/<alias> (vd snippets/favorite_js.bwt tải
  // /products/<alias>?view=favorite). 2026-10-10: thiếu route này dev-server trả 404 ⇒ favorite_js tưởng SP
  // không tồn tại và xoá khỏi danh sách yêu thích ngay sau khi bấm tim.
  if (parts[0] === 'products' && parts.length === 2 && mockModule.byAlias[parts[1]]) {
    return { tpl: productTpl(parts[1]), routeParams: { productAlias: parts[1] } };
  }

  // /collections (danh sách toàn bộ danh mục) và /collections/:handle
  if (parts[0] === 'collections') {
    if (parts.length === 1) return { tpl: 'list_collections', routeParams: {} };
    if (parts.length === 2) return { tpl: 'collection', routeParams: { collectionHandle: parts[1] } };
  }

  // Root-level 1-segment slug — thứ tự ưu tiên khớp đúng cách Sapo thật phân
  // giải: trang tùy biến > sản phẩm (byAlias thật) > danh mục (collectionsData
  // thật) > danh mục placeholder CHỈ KHI slug này thật sự được menu điều
  // hướng của site trỏ tới (data/navigation.js) — ví dụ "ĐIỀU TRỊ CHUYÊN
  // NGHIỆP" → /dieu-tri-chuyen-nghiep chưa có collection thật trong demo data,
  // nhưng đây LÀ 1 link thật trên site nên phải render được (khác 1 URL gõ
  // sai/không tồn tại ở đâu cả → vẫn phải 404 thật, xem getKnownNavSlugs()).
  if (parts.length === 1) {
    const slug = parts[0];
    if (PAGE_HANDLE_MAP[slug]) return { tpl: PAGE_HANDLE_MAP[slug], routeParams: {} };
    // 2026-11-18: Trang nội dung thật trong data/pages-data.json chưa có template riêng ⇒ dùng templates/page.bwt (như Sapo).
    if (mockModule.realPages && mockModule.realPages[slug]) return { tpl: 'page', routeParams: { pageHandle: slug } };
    if (mockModule.byAlias[slug]) return { tpl: productTpl(slug), routeParams: { productAlias: slug } };
    if (mockModule.collectionsData[slug]) return { tpl: 'collection', routeParams: { collectionHandle: slug } };
    if (getKnownNavSlugs().has(slug)) return { tpl: 'collection', routeParams: { collectionHandle: slug } };
  }

  return null; // không khớp gì → caller render 404 thật
}

// ── Giỏ hàng thật (cookie-based) ─────────────────────────────────────────
// REOPEN 2026-09-11: "Mua ngay" trước đây không làm gì vì /cart/add.js chưa
// tồn tại (404). Persist qua cookie (không session server-side) để hoạt động
// đúng cả trên Vercel serverless (mỗi request có thể là 1 instance khác).
const CART_COOKIE = 'pc_cart_items';

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(header.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
    const idx = p.indexOf('=');
    return [decodeURIComponent(p.slice(0, idx)), decodeURIComponent(p.slice(idx + 1))];
  }));
}

function readCartLines(req) {
  try {
    const cookies = parseCookies(req);
    if (!cookies[CART_COOKIE]) return [];
    const raw = Buffer.from(cookies[CART_COOKIE], 'base64').toString('utf8');
    const lines = JSON.parse(raw);
    return Array.isArray(lines) ? lines : [];
  } catch (_) {
    return [];
  }
}

function writeCartCookie(res, lines) {
  const raw = Buffer.from(JSON.stringify(lines)).toString('base64');
  res.setHeader('Set-Cookie', `${CART_COOKIE}=${raw}; Path=/; Max-Age=2592000; SameSite=Lax`);
}

function findVariant(variantId) {
  const { byAlias } = mockModule;
  for (const product of Object.values(byAlias)) {
    const variant = (product.variants || []).find((v) => String(v.id) === String(variantId));
    if (variant) return { product, variant };
  }
  return null;
}

function buildCartFromLines(lines) {
  const items = lines.map((line) => {
    const found = findVariant(line.variantId);
    if (!found) return null;
    const { product, variant } = found;
    return {
      id: variant.id,
      product_id: product.id,
      variant_id: variant.id,
      title: product.name,
      variant_title: variant.title,
      url: product.url,
      image: (product.featured_image && product.featured_image.src) || product.featured_image || '', // cart.js của Sapo trả image là CHUỖI URL (trước đây trả object ⇒ template ajaxcart ra src="[object Object]" và sinh request 404)
      sku: variant.sku,
      quantity: line.quantity,
      price: variant.price,
      compare_at_price: variant.compare_at_price,
      line_price: variant.price * line.quantity,
      product,
      variant,
      vendor: product.vendor,
      properties: {},
    };
  }).filter(Boolean);
  return {
    item_count: items.reduce((s, i) => s + i.quantity, 0),
    total_price: items.reduce((s, i) => s + i.line_price, 0),
    items,
    note: '',
    attributes: {},
  };
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let body = '';
    let bytes = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (maxBytes && bytes > maxBytes) { tooLarge = true; return; }
      body += chunk;
    });
    req.on('end', () => tooLarge ? reject(new Error('payload_too_large')) : resolve(body));
    req.on('error', reject);
  });
}

// Parser multipart/form-data tối giản — chỉ đọc field text (name/value), bỏ
// qua file upload. Đủ dùng cho form thêm giỏ hàng của theme này (toàn field
// ẩn text: variantId/quantity...), KHÔNG phải parser tổng quát.
function parseMultipart(raw, contentType) {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType);
  const boundary = boundaryMatch && (boundaryMatch[1] || boundaryMatch[2]);
  if (!boundary) return {};
  const parts = raw.split(`--${boundary}`);
  const result = {};
  for (const part of parts) {
    const nameMatch = /name="([^"]+)"/.exec(part);
    if (!nameMatch) continue;
    const sep = part.indexOf('\r\n\r\n');
    if (sep === -1) continue;
    const value = part.slice(sep + 4).replace(/\r\n--$/, '').replace(/\r\n$/, '');
    result[nameMatch[1]] = value;
  }
  return result;
}

function parseBody(req, raw) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('application/json')) {
    try { return JSON.parse(raw || '{}'); } catch (_) { return {}; }
  }
  if (contentType.includes('multipart/form-data')) {
    // Submit form gốc của trình duyệt (enctype="multipart/form-data") khi JS
    // chưa kịp intercept — xem route /cart/add (không .js).
    return parseMultipart(raw || '', contentType);
  }
  // application/x-www-form-urlencoded — Bizweb.addItemFromForm() dùng
  // jQuery(form).serialize() + $.ajax(string data) nên LUÔN gửi urlencoded
  // (enctype="multipart/form-data" trên thẻ <form> chỉ áp dụng cho submit
  // form gốc của trình duyệt, không áp dụng cho đường đi AJAX thật này —
  // xem snippets/ajaxcartfunction.bwt formOverride()).
  const params = new URLSearchParams(raw || '');
  return Object.fromEntries(params.entries());
}

// ── Detect layout: đọc {% layout 'name' %} từ dòng đầu template ─────────────
function detectLayout(tpl) {
  const resolvedTpl = resolveTemplatePath(tpl);
  for (const dir of TEMPLATE_DIRS) {
    const filepath = path.join(dir, resolvedTpl + '.bwt');
    if (fs.existsSync(filepath)) {
      // Không giới hạn vài trăm ký tự đầu: các template lớn thường mở đầu bằng
      // comment mô tả dài trước {% layout %}. Cắt ngắn làm preview chọn nhầm
      // layout theme, khiến trang MOPS mất các dependency (Vue/CSS) của nó.
      const source = fs.readFileSync(filepath, { encoding: 'utf8' });
      // `{% layout none %}` (không nháy) = trả thẳng nội dung template, không bọc layout.
      if (/\{%-?\s*layout\s+none\s*-?%\}/.test(source)) return 'none';
      const m = source.match(/\{%-?\s*layout\s+['"](\w[\w-]*)['"]\s*-?%\}/);
      return m ? m[1] : 'theme';
    }
  }
  return 'theme';
}

// ── Render full page via layouts/theme.bwt ────────────────────────────────
// routeParams: khớp với getContext(templateName, routeParams) trong preview-mock.js
// — chỉ router pretty-URL (resolvePrettyPath) hoặc route /search truyền vào.
async function renderFullPage(tpl = 'index', queryParams = null, routeParams = {}) {
  const finalRouteParams = { ...routeParams };
  // L03b17 (01/11/2026): `?guest=1` ⇒ xem trang customer-gated (vd /patient-portal) ở trạng thái KHÁCH chưa
  // đăng nhập (customer = null như Sapo thật) — để kiểm nhánh `{% else %}` mà mock customer mặc định che mất.
  if (queryParams && queryParams.get('guest') === '1') finalRouteParams.guest = true;
  // L03b19 (01/11/2026): `?svc=none|noimg|free` ⇒ dựng 3 nhánh của page.skinhealthy-service-detail mà SP demo mặc định
  // che mất (không có product / SP không ảnh / giá 0 ⇒ nút tư vấn) — xử lý trong preview-mock.js getContext.
  const svcState = queryParams && queryParams.get('svc');
  if (svcState && /^(none|noimg|free)$/.test(svcState)) finalRouteParams.svcState = svcState;
  // L03b35 (04/11/2026): `?tiers=demo` ⇒ bật hạng thành viên (/loyalty) / gói đại lý (/dai-ly-b2b) MẪU (preview-mock.js
  // TIERS_DEMO_SETTINGS) để dựng danh sách quyền lợi chứa icon — settings_data.json để trống các ô này.
  if (queryParams && queryParams.get('tiers') === 'demo') finalRouteParams.tiersDemo = true;
  // L03b37 (09/11/2026): `?lt=noimg` ⇒ bài «Vấn đề da» (blog van-de-da) không ảnh + tag icon: mẫu (preview-mock.js) để dựng
  // nhánh ô icon của snippets/lieu_trinh_concerns.bwt — dữ liệu mẫu đều có ảnh nên nhánh này không hiện.
  if (queryParams && queryParams.get('lt') === 'noimg') finalRouteParams.ltNoImg = true;
  // L03b40 (09/11/2026): `?ba=demo` ⇒ khối «Trước & Sau» /skin-health-beauty có ảnh MẪU (preview-mock.js BA_DEMO_SETTINGS) để
  // dựng thanh kéo so sánh (tay kéo icon) — settings_data.json để trống các ô ảnh trước/sau.
  if (queryParams && queryParams.get('ba') === 'demo') finalRouteParams.baDemo = true;
  if (tpl === 'search' && queryParams && !Object.prototype.hasOwnProperty.call(finalRouteParams, 'searchQuery')) {
    finalRouteParams.searchQuery = queryParams.get('query') || queryParams.get('q') || '';
    finalRouteParams.searchType = queryParams.get('type') || 'product';
    finalRouteParams.searchSort = queryParams.get('sortby') || '';
  }
  const ctx = mockModule.getContext(tpl, finalRouteParams);
  // 18/11/2026: số trang hiện tại cho tag paginate (?page=N)
  ctx.__page = (queryParams && parseInt(queryParams.get('page'), 10)) || 1;
  // Alternate template `?view=<tên>` như Sapo thật: /<alias>?view=viewed → product.viewed.bwt.
  // Trước đây bị bỏ qua nên section "Sản phẩm đã xem" (snippets/section_product_viewed.bwt) nhận
  // về NGUYÊN trang (header + dev toolbar) và chèn vào swiper — lỗi preview local 2026-10-03.
  const viewName = queryParams && queryParams.get('view');
  if (viewName && /^[\w-]+$/.test(viewName)) {
    const altTpl = `${tpl}.${viewName}`;
    const resolvedAlt = resolveTemplatePath(altTpl);
    if (TEMPLATE_DIRS.some((dir) => fs.existsSync(path.join(dir, resolvedAlt + '.bwt')))) tpl = altTpl;
  }
  const resolvedTpl = resolveTemplatePath(tpl);

  // 1. Render template body → content_for_layout
  let contentForLayout = '';
  try {
    contentForLayout = await engine.renderFile(resolvedTpl, ctx);
  } catch (e) {
    console.warn(`[render] template ${resolvedTpl}.bwt:`, e.message);
    contentForLayout = `<div class="container" style="padding:40px 0;">
      <div style="background:#fff0f0;border:1px solid #f00;padding:20px;border-radius:8px;">
        <strong>Lỗi render template <code>${resolvedTpl}.bwt</code>:</strong><br><pre style="font-size:12px;">${e.message}</pre>
      </div></div>`;
  }

  // 2. Render full layout (detect từ {% layout %} tag của template)
  const layoutName = detectLayout(tpl);
  if (layoutName === 'none') return contentForLayout;
  const fullCtx = { ...ctx, content_for_layout: contentForLayout, content_for_header: '' };
  let html;
  try {
    html = await engine.renderFile(layoutName, fullCtx);
  } catch (e) {
    console.error(`[render] ${layoutName}.bwt:`, e.message);
    throw e;
  }

  // 3. Chỉ inject công cụ preview khi chạy local (KHÔNG bật trên Vercel — badge
  //    live-reload + script bypass lazyBlockProduct chỉ có ý nghĩa cho dev
  //    local; trên site thật, IntersectionObserver gốc của assets/index.js
  //    tự hoạt động đúng khi người xem thật cuộn trang).
  if (!IS_STATIC_EXPORT && !IS_PROD_SERVER) {
    html = html.replace('</head>', devToolbarStyle() + '\n</head>');
    html = html.replace('</body>', devToolbarHtml(tpl) + '\n</body>');
  }

  // 4. Inject fake app blocks (dev only) — chỉ trên homepage.
  //    Đổ vào ĐÚNG container thật (.ab-most-view-product-module ở cuối index.bwt)
  //    để khớp thứ tự production: ...sections... → Sản phẩm xem nhiều nhất → Danh mục nổi bật → footer.
  if (!IS_STATIC_EXPORT && tpl === 'index') {
    var mostViewHolder = '<div class="ab-most-view-product-module ab-hide"></div>';
    if (html.indexOf(mostViewHolder) !== -1) {
      html = html.replace(mostViewHolder, devMostViewHtml());
    } else {
      // fallback: chèn trước footer nếu không tìm thấy container
      html = html.replace('<footer class="footer">', devMostViewHtml() + '\n<footer class="footer">');
    }
  }

  return html;
}

// (legacy, unused — kept for reference)
function _buildPage(renderedHeader, renderedBody, activeTemplate) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Preview — PHARMA COSMETICS</title>

<!-- Google Fonts -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@300;400;500;600;700&display=swap" rel="stylesheet">

<!-- Bootstrap 4 (CDN thay cho file local) -->
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@4.6.2/dist/css/bootstrap.min.css">

<!-- Sapo CSS từ assets/ (qua route /assets/) -->
<link rel="stylesheet" href="/assets/main.scss.css" onerror="console.warn('main.scss.css chưa compile — dùng Grunt để build')">

<style>
  html { font-size: 62.5%; }
  body { font-family: "Be Vietnam Pro", sans-serif; font-size: 1.4rem; color: #333; }

  /* Dev toolbar */
  #dev-toolbar {
    position: fixed; bottom: 0; left: 0; right: 0; z-index: 99999;
    background: #1e1e2e; color: #cdd6f4; font-family: monospace;
    font-size: 13px; padding: 6px 16px;
    display: flex; align-items: center; justify-content: space-between;
    border-top: 2px solid #89b4fa;
  }
  #dev-toolbar .status { display: flex; align-items: center; gap: 8px; }
  #dev-toolbar .dot {
    width: 8px; height: 8px; border-radius: 50%; background: #a6e3a1;
    animation: blink 2s infinite;
  }
  #dev-toolbar .dot.error { background: #f38ba8; animation: none; }
  @keyframes blink { 0%,100%{opacity:1} 50%{opacity:.3} }
  #dev-toolbar .tpl-badge {
    background: #313244; padding: 2px 8px; border-radius: 4px;
    color: #89b4fa; font-size: 12px;
  }
  #dev-toolbar select {
    background: #313244 !important; color: #cdd6f4 !important; border: 1px solid #45475a;
    border-radius: 4px; padding: 2px 6px; font-size: 12px; cursor: pointer;
  }
  #reload-badge {
    background: #f9e2af; color: #1e1e2e; padding: 2px 10px;
    border-radius: 4px; font-size: 12px; display: none;
  }
  body { padding-bottom: 42px; }
</style>
</head>
<body>

${renderedHeader}

<!-- ░░ PAGE BODY PLACEHOLDER ░░ -->
<div style="min-height:600px; background:#f5f5f5; padding:40px 0;">
  <div class="container">
    <div style="background:#fff; border-radius:8px; padding:32px; max-width:700px;">
      <h2 style="font-size:2rem; color:var(--mainColor, #3cb371); margin-bottom:16px;">
        Preview: <code style="font-size:1.6rem;">${activeTemplate}</code>
      </h2>
      <p style="color:#666; line-height:1.8;">
        Body của trang được render tại đây khi chọn template từ toolbar bên dưới.<br>
        Hiện tại đang preview <strong>Header</strong> + <strong>Header-menu</strong>.
      </p>
      ${renderedBody}
    </div>
  </div>
</div>

<!-- ░░ DEV TOOLBAR ░░ -->
<div id="dev-toolbar">
  <div class="status">
    <div class="dot" id="ws-dot"></div>
    <span id="ws-label">Đang kết nối...</span>
    <span id="reload-badge">🔄 Đã reload</span>
  </div>
  <div style="display:flex; align-items:center; gap:12px;">
    <span>Template:</span>
    <select id="tpl-select" onchange="location.href='/?tpl='+this.value">
      <option value="index" ${activeTemplate==='index'?'selected':''}>index (Trang chủ)</option>
      <option value="product" ${activeTemplate==='product'?'selected':''}>product (Sản phẩm)</option>
      <option value="collection" ${activeTemplate==='collection'?'selected':''}>collection (Danh mục)</option>
      <option value="cart" ${activeTemplate==='cart'?'selected':''}>cart (Giỏ hàng)</option>
      <option value="blog" ${activeTemplate==='blog'?'selected':''}>blog (Blog)</option>
    </select>
    <span class="tpl-badge">localhost:${PORT}</span>
  </div>
</div>

<!-- ░░ Live Reload via WebSocket ░░ -->
<script>
(function() {
  const dot   = document.getElementById('ws-dot');
  const label = document.getElementById('ws-label');
  const badge = document.getElementById('reload-badge');

  function connect() {
    const ws = new WebSocket('ws://localhost:${WS_PORT}');

    ws.onopen = () => {
      dot.classList.remove('error');
      label.textContent = 'Live — đang watch .bwt';
    };

    ws.onmessage = (e) => {
      if (e.data === 'reload') {
        badge.style.display = 'inline';
        setTimeout(() => location.reload(), 150);
      }
      if (e.data === 'error') {
        dot.classList.add('error');
        label.textContent = 'Lỗi render — xem console terminal';
      }
    };

    ws.onclose = () => {
      dot.classList.add('error');
      label.textContent = 'Mất kết nối — thử lại sau 2s...';
      setTimeout(connect, 2000);
    };
  }

  connect();
})();
</script>

</body>
</html>`;
}

// ── WebSocket server (live reload) + File watcher ─────────────────────────
// Chỉ có ý nghĩa cho local dev preview (1 process sống, filesystem thật) —
// bỏ qua hoàn toàn trên Vercel serverless (xem guard require.main === module
// cuối file). `clients`/`broadcast` khai báo sẵn ở scope ngoài vì requestHandler
// gọi broadcast('error') khi render lỗi — trên serverless đây là no-op an toàn
// (clients luôn rỗng vì wss không được tạo).
const clients = new Set();
function broadcast(msg) {
  clients.forEach((ws) => {
    if (ws.readyState === ws.OPEN) ws.send(msg);
  });
}

if (require.main === module) {
  const wss = new WebSocketServer({ port: WS_PORT });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
  });

  let reloadTimer = null;
  chokidar.watch([
    path.join(ROOT, 'snippets/**/*.bwt'),
    path.join(ROOT, 'Snippets/**/*.bwt'),
    path.join(ROOT, 'templates/**/*.bwt'),
    path.join(ROOT, 'layouts/**/*.bwt'),
    path.join(ROOT, 'assets/*.bwt'),
    path.join(ROOT, 'assets/*.css'),
    path.join(ROOT, 'assets/*.js'),
    path.join(ROOT, 'Assets/*.bwt'),
    path.join(ROOT, 'configs/settings_data.json'),
    path.join(ROOT, 'data/**/*.js'),
    path.join(ROOT, 'preview-mock.js'),
  ], { ignoreInitial: true, usePolling: false }).on('all', (event, filePath) => {
    const rel = path.relative(ROOT, filePath);
    console.log(`\n[watch] ${event}: ${rel}`);

    // Reload mock + xóa asset cache nếu settings HOẶC mock data (data/, preview-mock) thay đổi
    const isMockData = filePath.includes('settings_data.json')
      || filePath.startsWith(path.join(ROOT, 'data'))
      || filePath.includes('preview-mock.js');
    if (isMockData) {
      loadMock();
      assetCache.clear();
      console.log('[cache] Reload mock + xóa asset cache (settings/data thay đổi)');
    }

    // Xóa cache của asset .scss.bwt / .js.bwt bị thay đổi
    // dùng toLowerCase() vì Windows path có thể là Assets/ hoặc assets/
    if (filePath.toLowerCase().includes(path.join(ROOT, 'assets').toLowerCase())) {
      const baseName = path.basename(filePath);
      // main.scss.bwt → invalidate "main.scss.css"
      const cacheKey = baseName.replace(/\.bwt$/, '.css');
      assetCache.delete(cacheKey);
      assetCache.delete(baseName.replace(/\.bwt$/, ''));
      console.log('[cache] Xóa cache:', baseName, '→', cacheKey);
    }

    // Debounce 200ms để tránh nhiều event cùng lúc
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => broadcast('reload'), 200);
  });
}

// ── HTTP server ────────────────────────────────────────────────────────────
// requestHandler — tách riêng khỏi http.createServer(...) để export dùng lại
// được cho Vercel serverless (api/index.js require('../dev-server.js') lấy
// đúng hàm này, không khởi động chokidar/WebSocket/server.listen ở dưới —
// xem guard `require.main === module` cuối file).
async function requestHandler(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // Adapter cloud tùy chọn: chỉ nhận ảnh mà caller khai báo đã áp dụng face mask.
  // Flag không chứng minh ảnh ẩn danh; không có URL/token thì giữ luồng local.
  if (pathname === '/api/skin-analysis') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'method_not_allowed' }));
      return;
    }
    // Vercel cung cấp header hệ thống riêng để giữ IP client khi có proxy đứng
    // trước Vercel; không ưu tiên giá trị X-Forwarded-For do proxy/client truyền.
    const forwardedIp = process.env.VERCEL
      ? (req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'])
      : (req.headers['x-forwarded-for'] || req.socket.remoteAddress);
    const ip = String(forwardedIp || 'unknown').split(',')[0].trim();
    const rateAllowed = await allowSkinAnalysis(ip);
    if (rateAllowed === null) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: false, error: 'rate_limit_unavailable', fallback: 'client_edge' }));
      return;
    }
    if (!rateAllowed) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60' });
      res.end(JSON.stringify({ success: false, error: 'rate_limited', fallback: 'client_edge' }));
      return;
    }
    if (Number(req.headers['content-length'] || 0) > 6 * 1024 * 1024) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'payload_too_large', fallback: 'client_edge' }));
      return;
    }
    try {
      const raw = await readRequestBody(req, 6 * 1024 * 1024);
      const body = parseBody(req, raw);
      const provider = String(body.provider || 'auto');
      if (!['auto', 'perfect_corp', 'skinive', 'faceplusplus'].includes(provider)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, error: 'provider_not_supported', fallback: 'client_edge' }));
        return;
      }
      const consentAt = Date.parse(body.cloud_consent_at || '');
      if (body.cloud_consent !== true || !Number.isFinite(consentAt) || consentAt > Date.now() + 5 * 60 * 1000) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, error: 'cloud_consent_required', fallback: 'client_edge' }));
        return;
      }
      if (body.face_mask_applied !== true) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, error: 'face_mask_required', fallback: 'client_edge' }));
        return;
      }
      if (typeof body.image !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.image)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, error: 'invalid_image_payload', fallback: 'client_edge' }));
        return;
      }
      const adapterUrl = process.env.SKIN_ANALYSIS_ADAPTER_URL;
      const adapterToken = process.env.SKIN_ANALYSIS_ADAPTER_TOKEN;
      if (!adapterUrl || !adapterToken) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, error: 'cloud_adapter_not_configured', fallback: 'client_edge' }));
        return;
      }
      const target = new URL(adapterUrl);
      if (target.protocol !== 'https:') throw new Error('invalid_adapter_url');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      let upstream;
      try {
        upstream = await fetch(target, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adapterToken}` },
          body: JSON.stringify({ provider, image: body.image }),
          signal: controller.signal
        });
      } finally { clearTimeout(timeout); }
      if (!upstream.ok) throw new Error(`adapter_http_${upstream.status}`);
      const data = await upstream.json();
      const normalised = normaliseSkinAnalysis(data, provider);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(normalised));
    } catch (error) {
      const status = error && error.message === 'payload_too_large' ? 413 : 502;
      const code = status === 413 ? 'payload_too_large' : 'cloud_adapter_failed';
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: false, error: code, fallback: 'client_edge' }));
    }
    return;
  }

  // ── Route: /assets/<file> — compile .scss.bwt → CSS, .js.bwt → JS, serve statics
  if (pathname.startsWith('/assets/')) {
    const fileName = decodeURIComponent(pathname.replace('/assets/', ''));

    try {
      const asset = await compileAsset(fileName);

      if (!asset) {
        // Ảnh thiếu → trả về placeholder SVG thay vì 404
        const imgExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];
        const ext = path.extname(fileName).toLowerCase();
        if (imgExts.includes(ext)) {
          const label = encodeURIComponent(fileName.replace(/\.[^.]+$/, ''));
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#e8f5e9"/>
  <rect x="150" y="140" width="100" height="80" rx="6" fill="#c8e6c9"/>
  <circle cx="175" cy="160" r="12" fill="#a5d6a7"/>
  <polygon points="150,220 200,170 250,220" fill="#a5d6a7"/>
  <text x="200" y="270" font-family="sans-serif" font-size="13" fill="#555" text-anchor="middle">${decodeURIComponent(label)}</text>
  <text x="200" y="290" font-family="sans-serif" font-size="11" fill="#aaa" text-anchor="middle">placeholder</text>
</svg>`;
          res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' });
          res.end(svg);
        } else {
          res.writeHead(404); res.end(`/* 404: ${fileName} */`);
        }
        return;
      }

      if (asset.isBinary) {
        // File nhị phân: stream trực tiếp
        res.writeHead(200, { 'Content-Type': asset.mime });
        fs.createReadStream(asset.srcPath).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Type': asset.mime + '; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(asset.content);
      }
    } catch (err) {
      console.error('[asset error]', fileName, err.message);
      res.writeHead(500); res.end(`/* asset error: ${err.message} */`);
    }
    return;
  }

  // ── Route: script hệ thống Sapo nạp qua `bizweb_asset_url` (layouts/theme.bwt, template customer*).
  // N23 (30/10/2026): trên Sapo thật đây là file JS của Sapo; preview không có filter này nên URL thành /<tên>.js và rơi xuống
  // nhánh 404 cuối handler — trả NGUYÊN TRANG HTML 404 (≈ 500 KB/file × 3, nạp đồng bộ trong <head>) ⇒ trang đăng nhập/đăng ký
  // chậm giả 7–8 s ở 4G (đo ui-loop/evidence/N23). Trả stub JS rỗng: hành vi như cũ (không hàm nào được định nghĩa), đúng loại file.
  if (/^\/(bizweb-api|common|customer)\.js$/.test(pathname)) {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(`/* preview: stub ${pathname} — file hệ thống Sapo (bizweb_asset_url), không có ở local */\n`);
    return;
  }

  // ── Route: /products/<alias>.js — JSON sản phẩm kiểu Sapo (Bizweb.getProduct ⇒ popup xem nhanh assets/quickview.js.bwt).
  // L03b34 (03/11/2026): trước đây 404 ⇒ popup xem nhanh mở ra trống ở local, không kiểm được nội dung popup.
  // Hình dạng theo API Sapo: featured_image / images là chuỗi URL, options là [{ name, position }].
  const pcProdJs = pathname.match(/^\/products\/([^/]+)\.js$/);
  if (pcProdJs && mockModule && mockModule.byAlias[decodeURIComponent(pcProdJs[1])]) {
    const p = mockModule.byAlias[decodeURIComponent(pcProdJs[1])];
    const src = (x) => (x ? (typeof x === 'string' ? x : x.src) : null);
    const vs = (p.variants || []).map((v) => Object.assign({}, v, { featured_image: null }));
    const prices = vs.map((v) => v.price).filter((n) => typeof n === 'number');
    const cmp = vs.map((v) => v.compare_at_price || 0).concat([p.compare_at_price || 0]);
    const json = {
      id: p.id, name: p.name, alias: p.alias, url: p.url, summary: p.summary || '', content: p.content || '', vendor: p.vendor || '',
      type: p.type || '', tags: p.tags || [], available: p.available !== false, price: p.price,
      price_min: prices.length ? Math.min(...prices) : p.price, price_max: prices.length ? Math.max(...prices) : p.price,
      compare_at_price_min: Math.min(...cmp), compare_at_price_max: Math.max(...cmp),
      featured_image: src(p.featured_image), images: (p.images || []).map(src).filter(Boolean),
      options: (p.options || []).map((o, i) => ({ name: typeof o === 'string' ? o : o.name, position: i + 1 })),
      variants: vs,
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(json));
    return;
  }

  // ── Route: /cart.js — Sapo Cart API (giỏ hàng thật lưu cookie, xem đầu file)
  if (pathname === '/cart.js') {
    const cart = buildCartFromLines(readCartLines(req));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(cart));
    return;
  }

  // ── Route: /cart/add — submit form gốc (không qua AJAX, enctype=multipart
  // hoặc khi JS ajaxcartfunction.bwt lỗi/chưa init kịp) — thêm hàng thật rồi
  // 303 redirect về /cart, đúng kiểu progressive enhancement thay vì im lặng
  // không làm gì (bug gốc "Mua ngay không phản hồi" người dùng báo cáo).
  if (pathname === '/cart/add' && req.method === 'POST') {
    const raw = await readRequestBody(req);
    const body = parseBody(req, raw);
    const variantId = body.variantId || body.VariantId || body.id;
    const quantity = parseInt(body.quantity, 10) || 1;
    const lines = readCartLines(req);
    if (variantId && findVariant(variantId)) {
      const existing = lines.find((l) => String(l.variantId) === String(variantId));
      if (existing) existing.quantity += quantity;
      else lines.push({ variantId, quantity });
      writeCartCookie(res, lines);
    }
    res.writeHead(303, { Location: '/cart' });
    res.end();
    return;
  }

  // ── Route: /cart/add.js — thêm dòng hàng (Bizweb.addItemFromForm real path)
  if (pathname === '/cart/add.js' && req.method === 'POST') {
    const raw = await readRequestBody(req);
    const body = parseBody(req, raw);
    const variantId = body.variantId || body.VariantId || body.id;
    const quantity = parseInt(body.quantity, 10) || 1;
    if (!variantId || !findVariant(variantId)) {
      res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ status: 422, message: 'Not found', description: 'variant not found' }));
      return;
    }
    const lines = readCartLines(req);
    const existing = lines.find((l) => String(l.variantId) === String(variantId));
    if (existing) existing.quantity += quantity;
    else lines.push({ variantId, quantity });
    writeCartCookie(res, lines);
    const cart = buildCartFromLines(lines);
    const addedItem = cart.items.find((i) => String(i.variant_id) === String(variantId));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(addedItem));
    return;
  }

  // ── Route: /cart/change.js — sửa số lượng 1 dòng hàng (quantity=0 → xoá)
  if (pathname === '/cart/change.js' && req.method === 'POST') {
    const raw = await readRequestBody(req);
    const body = parseBody(req, raw);
    const quantity = parseInt(body.quantity, 10);
    let lines = readCartLines(req);
    // 2026-10-16: "line" là SỐ THỨ TỰ dòng (1-based) như Sapo thật (ajaxcartfunction gửi quantity=&line=) — trước đây
    // bị coi là variantId nên nút Xóa / +/- ở trang giỏ preview không có tác dụng.
    const lineIdx = parseInt(body.line, 10);
    const byLine = !body.variantId && !body.VariantId && !body.id && lineIdx > 0 && lines[lineIdx - 1];
    const variantId = body.variantId || body.VariantId || body.id || (byLine ? byLine.variantId : null);
    if (variantId != null) {
      if (!quantity) lines = lines.filter((l) => String(l.variantId) !== String(variantId));
      else {
        const existing = lines.find((l) => String(l.variantId) === String(variantId));
        if (existing) existing.quantity = quantity;
      }
    }
    writeCartCookie(res, lines);
    const cart = buildCartFromLines(lines);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(cart));
    return;
  }

  // ── Route: /cart/clear.js — xoá sạch giỏ hàng
  if (pathname === '/cart/clear.js' && req.method === 'POST') {
    await readRequestBody(req);
    writeCartCookie(res, []);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(buildCartFromLines([])));
    return;
  }

  // ── Route: /__pages — danh sách mọi trang preview (dev)
  if (pathname === '/__pages') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(devAllPagesHtml());
    return;
  }

  // ── Route: / — render preview
  if (pathname === '/' || pathname === '') {
    const tpl = url.searchParams.get('tpl') || 'index';
    // 2026-10-13: ?tpl=<tên> không có file templates/<tên>.bwt ⇒ trước đây lỗi ENOENT thô. Sapo chọn template theo
    // dữ liệu chứ không theo tên blog: ?tpl=blog.<handle> → /blogs/<handle>; còn lại báo rõ template không tồn tại.
    // Template theo suffix (blog.video, article.video) cần đúng blog/bài có template_suffix đó — ?tpl= sẽ lấy nhầm blog tin-tuc.
    {
      const m = /^(blog|article)\.(.+)$/.exec(tpl);
      if (m) {
        const blogsList = Object.values(mockModule.blogsObj || {});
        const hit = m[1] === 'blog'
          ? blogsList.find((b) => b.template_suffix === m[2])
          : blogsList.flatMap((b) => b.articles || []).find((a) => a.template_suffix === m[2]);
        if (hit && hit.url) { res.writeHead(302, { Location: hit.url }); res.end(); return; }
      }
    }
    const tplFile = resolveTemplatePath(tpl) + '.bwt';
    if (!TEMPLATE_DIRS.some((dir) => fs.existsSync(path.join(dir, tplFile)))) {
      const [base, handle] = tpl.split(/\.(.+)/);
      const blogsObj = mockModule.blogsObj || {};
      if (base === 'blog' && handle && blogsObj[handle]) { res.writeHead(302, { Location: `/blogs/${handle}` }); res.end(); return; }
      if (base === 'page' && handle && PAGE_HANDLE_MAP[handle]) { res.writeHead(302, { Location: `/${handle}` }); res.end(); return; }
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<meta charset="utf-8"><div style="font:15px/1.6 system-ui;max-width:640px;margin:48px auto;padding:0 16px">`
        + `<h1 style="font-size:20px">Không có template <code>${tpl.replace(/[<>&"]/g, '')}.bwt</code></h1>`
        + `<p>Trang tổng tin tức: <a href="/tin-tuc">/tin-tuc</a> (page.tin-tuc) · Danh mục bài viết: <a href="/blogs/tin-tuc-va-kien-thuc">/blogs/tin-tuc</a> (blog.bwt)`
        + ` · Video: <a href="/blogs/video">/blogs/video</a> (blog.video).</p><p><a href="/">← Trang chủ</a></p></div>`);
      return;
    }
    try {
      const html = await renderFullPage(tpl, url.searchParams, { cartOverride: buildCartFromLines(readCartLines(req)) });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      console.error('[render error]', err);
      broadcast('error');
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Render error: ' + err.message);
    }
    return;
  }

  // ── Pretty-URL routes (cart, search, account/*, blogs/*, collections/*,
  // pages/*, /:alias sản phẩm|danh mục|trang tuỳ biến) — xem resolvePrettyPath.
  {
    const matched = resolvePrettyPath(pathname, url.searchParams);
    if (matched) {
      if (matched.redirect) {
        res.writeHead(302, { Location: matched.redirect });
        res.end();
        return;
      }
      try {
        const routeParams = { ...matched.routeParams, cartOverride: buildCartFromLines(readCartLines(req)) };
        const html = await renderFullPage(matched.tpl, url.searchParams, routeParams);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } catch (err) {
        console.error('[render error]', matched.tpl, err);
        broadcast('error');
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Render error: ' + err.message);
      }
      return;
    }
  }

  // ── Route: /api/settings — Local settings API
  if (pathname === '/api/settings') {
    if (req.method === 'GET') {
      try {
        const schemaRaw = fs.readFileSync(path.join(ROOT, 'configs/settings_schema.json'), 'utf8');
        const dataRaw = fs.readFileSync(path.join(ROOT, 'configs/settings_data.json'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ schema: JSON.parse(schemaRaw), data: JSON.parse(dataRaw) }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const newSettings = JSON.parse(body);
          const dataFilePath = path.join(ROOT, 'configs/settings_data.json');
          const backupPath = path.join(ROOT, 'configs', 'settings_data.backup.' + Date.now() + '.json');
          if (fs.existsSync(dataFilePath)) fs.copyFileSync(dataFilePath, backupPath);
          fs.writeFileSync(dataFilePath, JSON.stringify(newSettings, null, 2), 'utf8');
          loadMock();
          assetCache.clear();
          broadcast('change', 'settings_data.json');
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: true, message: 'Settings saved successfully' }));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }
  }

  // ── Route: /admin/settings — Local Theme Settings Dashboard
  if (pathname === '/admin/settings') {
    const htmlPath = path.join(ROOT, 'dev-preview/settings-admin.html');
    if (fs.existsSync(htmlPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(htmlPath, 'utf8'));
      return;
    }
  }
  // ── Route: /__data.json — raw JSON context (dùng với fetch / Postman)
  if (pathname === '/__data.json') {
    const ctx = mockModule.getContext('index');
    // Serialize an toàn: bỏ circular / quá sâu
    const payload = {
      settings:    ctx.settings,
      store:       ctx.store,
      home_sections: Object.fromEntries(
        Array.from({length:18},(_,i)=>i+1)
          .map(i=>[`home_section_${i}`, ctx.settings[`home_section_${i}`]||null])
          .filter(([,v])=>v)
      ),
      collections: Object.fromEntries(
        Object.entries(ctx.collections).map(([k,v])=>[k, {
          name: v.name, alias: v.alias, products_count: v.products_count,
        }])
      ),
      linklists: Object.fromEntries(
        Object.entries(ctx.linklists).map(([k,v])=>[k,{
          title: v.title, links_count: (v.links||[]).length,
        }])
      ),
      sample_product: ctx.collections['all']?.products?.[0] || null,
      articles_count: (ctx.articles||[]).length,
      cart: { item_count: ctx.cart?.item_count, total_price: ctx.cart?.total_price },
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(payload, null, 2));
    return;
  }

  // ── Route: /debug — trang debug HTML trực quan
  if (pathname === '/debug') {
    const ctx  = mockModule.getContext('index');
    const s    = ctx.settings;

    // Home sections đang active
    const homeSections = Array.from({length:18},(_,i)=>i+1)
      .map(i=>({ slot:`home_section_${i}`, value: s[`home_section_${i}`]||null }))
      .filter(x=>x.value && x.value !== 'none');

    // Collections summary
    const collSummary = Object.entries(ctx.collections)
      .sort((a,b)=> b[1].products_count - a[1].products_count)
      .slice(0, 40)
      .map(([k,v])=>({ handle:k, name:v.name, count:v.products_count }));

    // Settings: chỉ lấy key ngắn có giá trị có nghĩa
    const settingsRows = Object.entries(s)
      .filter(([k,v])=> typeof v !== 'object' && String(v).length < 200)
      .sort(([a],[b])=>a.localeCompare(b));

    // Sample product
    const sp = ctx.collections['all']?.products?.[0];

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>🔍 Debug — PHARMA COSMETICS Preview</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:monospace;font-size:13px;background:#0f1117;color:#e2e8f0;line-height:1.5}
  .header{background:#1e293b;padding:16px 24px;border-bottom:2px solid #3cb371;display:flex;align-items:center;gap:16px;position:sticky;top:0;z-index:10}
  .header h1{font-size:16px;color:#3cb371}
  .header a{color:#94a3b8;text-decoration:none;font-size:12px;padding:4px 10px;border:1px solid #334155;border-radius:4px}
  .header a:hover{background:#1e293b;color:#e2e8f0}
  .tabs{display:flex;gap:0;padding:0 24px;background:#1a2232;border-bottom:1px solid #2d3748}
  .tab{padding:10px 18px;cursor:pointer;color:#64748b;font-size:13px;border-bottom:2px solid transparent;user-select:none}
  .tab.active{color:#3cb371;border-bottom-color:#3cb371}
  .panel{display:none;padding:20px 24px;max-height:calc(100vh - 110px);overflow-y:auto}
  .panel.active{display:block}
  .section-title{font-size:12px;color:#3cb371;text-transform:uppercase;letter-spacing:.08em;margin-bottom:10px;margin-top:20px}
  .section-title:first-child{margin-top:0}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th{background:#1e293b;color:#94a3b8;text-align:left;padding:6px 10px;position:sticky;top:0}
  td{padding:5px 10px;border-bottom:1px solid #1e293b;vertical-align:top;word-break:break-all}
  tr:hover td{background:#1a2232}
  .badge{display:inline-block;padding:2px 7px;border-radius:3px;font-size:11px}
  .badge.green{background:#14532d;color:#4ade80}
  .badge.gray{background:#1e293b;color:#64748b}
  .badge.yellow{background:#422006;color:#fbbf24}
  .badge.red{background:#450a0a;color:#f87171}
  .search{background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:6px 12px;border-radius:4px;font-size:12px;width:100%;margin-bottom:12px;font-family:monospace}
  .search:focus{outline:none;border-color:#3cb371}
  pre{background:#1e293b;padding:16px;border-radius:6px;overflow-x:auto;font-size:11px;color:#a5f3fc;line-height:1.6}
  .kv-key{color:#93c5fd;min-width:200px}
  .kv-val{color:#e2e8f0}
  .kv-val.bool-true{color:#4ade80}
  .kv-val.bool-false{color:#f87171}
  .kv-val.num{color:#fbbf24}
  .slot-name{color:#93c5fd}
  .slot-val{color:#4ade80}
  .slot-none{color:#475569}
</style>
</head>
<body>
<div class="header">
  <h1>🔍 Debug — Mock Data Context</h1>
  <a href="/">← Preview</a>
  <a href="/__data.json" target="_blank">JSON raw</a>
  <span style="margin-left:auto;color:#475569;font-size:11px">localhost:${PORT}</span>
</div>

<div class="tabs">
  <div class="tab active" onclick="showTab('sections')">Home Sections</div>
  <div class="tab" onclick="showTab('collections')">Collections</div>
  <div class="tab" onclick="showTab('product')">Sample Product</div>
  <div class="tab" onclick="showTab('settings')">Settings (${settingsRows.length})</div>
  <div class="tab" onclick="showTab('nav')">Navigation</div>
</div>

<!-- TAB: Home Sections -->
<div class="panel active" id="tab-sections">
  <div class="section-title">Slots đang active (home_section_1..18)</div>
  <table>
    <tr><th>Slot</th><th>Section snippet</th><th>Collection</th><th>Products</th></tr>
    ${homeSections.map(({slot,value})=>{
      const colKey = s[slot.replace('home_section_','section_col_')] ||
                     s['section_sale_col'] ||
                     s['section_tab_1_col_1'] || '';
      const col = ctx.collections[colKey];
      const pCount = col ? col.products_count : '—';
      return `<tr>
        <td class="kv-key">${slot}</td>
        <td><span class="slot-val">${value}</span></td>
        <td class="slot-name">${colKey||'—'}</td>
        <td>${pCount}</td>
      </tr>`;
    }).join('')}
  </table>
  <div class="section-title" style="margin-top:24px">Slot trống (none / chưa dùng)</div>
  <table>
    <tr><th>Slot</th><th>Giá trị</th></tr>
    ${Array.from({length:18},(_,i)=>i+1)
      .filter(i=>!s[`home_section_${i}`] || s[`home_section_${i}`]==='none')
      .map(i=>`<tr><td class="kv-key">home_section_${i}</td><td class="slot-none">${s[`home_section_${i}`]||'(chưa có)'}</td></tr>`)
      .join('')}
  </table>
  <p style="margin-top:16px;color:#475569;font-size:11px">
    Muốn thêm section: sửa <code style="color:#93c5fd">data/settings-demo.js</code> → <code style="color:#4ade80">overrideSettings</code>
  </p>
</div>

<!-- TAB: Collections -->
<div class="panel" id="tab-collections">
  <input class="search" id="coll-search" placeholder="Tìm handle collection..." oninput="filterTable(this,'coll-table')">
  <table id="coll-table">
    <tr><th>Handle</th><th>Tên</th><th>Products</th><th>Nguồn</th></tr>
    ${collSummary.map(({handle,name,count})=>{
      const isReal = !require('./data/collections').collectionsData[handle];
      return `<tr data-search="${handle} ${name}">
        <td class="kv-key">${handle}</td>
        <td>${name||'—'}</td>
        <td><span class="badge ${count>0?'green':'gray'}">${count}</span></td>
        <td><span class="badge ${isReal?'yellow':'gray'}">${isReal?'fallback (real store)':'mock data'}</span></td>
      </tr>`;
    }).join('')}
  </table>
</div>

<!-- TAB: Sample Product -->
<div class="panel" id="tab-product">
  <div class="section-title">Sản phẩm đầu tiên trong collection "all"</div>
  ${sp ? `
  <table style="margin-bottom:16px">
    <tr><th>Trường</th><th>Giá trị</th></tr>
    ${[
      ['id',sp.id],['name',sp.name],['alias',sp.alias],['url',sp.url],
      ['available',sp.available],['price',sp.price],['compare_at_price',sp.compare_at_price],
      ['variants count',sp.variants?.length],
      ['variants[0].title',sp.variants?.[0]?.title],
      ['variants[0].price',sp.variants?.[0]?.price],
      ['variants[0].compare_at_price',sp.variants?.[0]?.compare_at_price],
      ['variants[0].id',sp.variants?.[0]?.id],
      ['variants[0].sku',sp.variants?.[0]?.sku],
      ['featured_image.src',sp.featured_image?.src],
      ['images count',sp.images?.length],
      ['tags',sp.tags?.join(', ')],
      ['selected_or_first_available_variant.price',sp.selected_or_first_available_variant?.price],
      ['metafields.custom.Video',sp.metafields?.custom?.Video||'(trống)'],
      ['metafields.custom.Quycach',sp.metafields?.custom?.Quycach||'(trống)'],
    ].map(([k,v])=>{
      const cls = typeof v==='boolean' ? (v?'bool-true':'bool-false') : typeof v==='number' ? 'num' : '';
      return `<tr><td class="kv-key">${k}</td><td class="kv-val ${cls}">${v}</td></tr>`;
    }).join('')}
  </table>
  <div class="section-title">Full JSON</div>
  <pre>${JSON.stringify(sp, null, 2).replace(/</g,'&lt;')}</pre>
  ` : '<p>Không có sản phẩm</p>'}
</div>

<!-- TAB: Settings -->
<div class="panel" id="tab-settings">
  <input class="search" id="set-search" placeholder="Tìm key hoặc value settings..." oninput="filterTable(this,'set-table')">
  <table id="set-table">
    <tr><th>Key</th><th>Value</th><th>Type</th></tr>
    ${settingsRows.map(([k,v])=>{
      const type = typeof v;
      const cls  = type==='boolean' ? (v?'bool-true':'bool-false') : type==='number' ? 'num' : '';
      const badge= type==='boolean' ? `<span class="badge ${v?'green':'red'}">${v}</span>` :
                   type==='number'  ? `<span class="badge yellow">${v}</span>` : '';
      return `<tr data-search="${k} ${v}">
        <td class="kv-key">${k}</td>
        <td class="kv-val ${cls}">${badge||String(v).slice(0,120)}</td>
        <td style="color:#475569">${type}</td>
      </tr>`;
    }).join('')}
  </table>
</div>

<!-- TAB: Navigation -->
<div class="panel" id="tab-nav">
  ${Object.entries(ctx.linklists)
    .filter(([,v])=>(v.links||[]).length>0)
    .map(([handle, ll])=>`
    <div class="section-title">${handle} — "${ll.title}" (${(ll.links||[]).length} links)</div>
    <table style="margin-bottom:16px">
      <tr><th>Title</th><th>URL</th><th>Sub-links</th></tr>
      ${(ll.links||[]).map(l=>`<tr>
        <td>${l.title}</td>
        <td class="kv-key">${l.url}</td>
        <td style="color:#475569">${(l.links||[]).length>0?(l.links||[]).map(s=>s.title).join(', '):''}</td>
      </tr>`).join('')}
    </table>
  `).join('')}
</div>

<script>
function showTab(id) {
  document.querySelectorAll('.tab').forEach((t,i)=>{
    const ids=['sections','collections','product','settings','nav'];
    t.classList.toggle('active', ids[i]===id);
  });
  document.querySelectorAll('.panel').forEach(p=>{
    p.classList.toggle('active', p.id==='tab-'+id);
  });
}
function filterTable(input, tableId) {
  const q = input.value.toLowerCase();
  document.querySelectorAll('#'+tableId+' tr[data-search]').forEach(row=>{
    row.style.display = row.dataset.search.toLowerCase().includes(q) ? '' : 'none';
  });
}
</script>
</body>
</html>`;

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return;
  }

  try {
    const html = await renderFullPage('404', null, { cartOverride: buildCartFromLines(readCartLines(req)) });
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (err) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}

const server = http.createServer(requestHandler);

// ── Chỉ chạy chokidar/WebSocket/server.listen khi `node dev-server.js` chạy
// trực tiếp (local dev preview). Khi file này bị require() bởi api/index.js
// (Vercel serverless) — module.exports = requestHandler bên dưới — các side
// effect này KHÔNG chạy: serverless không có filesystem watch, không giữ 1
// process sống để nhận WebSocket, và không tự listen port (Vercel tự quản lý).
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════════╗
║   PHARMA COSMETICS — Dev Preview Server          ║
╠══════════════════════════════════════════════════╣
║  🌐  Preview : http://localhost:${PORT}              ║
║  🔍  Debug   : http://localhost:${PORT}/debug        ║
║  📦  JSON    : http://localhost:${PORT}/__data.json  ║
║  🔌  WS      : ws://localhost:${WS_PORT}             ║
║  👁  Watching: snippets/, assets/, configs/      ║
╚══════════════════════════════════════════════════╝

Save bất kỳ file .bwt nào → browser tự reload.
`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`❌ Port ${PORT} đang bận. Tắt process khác hoặc đổi PORT trong dev-server.js`);
    } else {
      console.error('Server error:', err);
    }
    process.exit(1);
  });
}

module.exports = requestHandler;
