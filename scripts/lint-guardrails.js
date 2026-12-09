'use strict';

/*
 * Guardrail CSS/markup (2026-10-03) — chặn vi phạm MỚI, không bắt sửa ngược code cũ.
 * Đếm theo từng file: mã hex hardcode (ngoài snippets/design_tokens.bwt), !important, thuộc tính
 * style="" tĩnh trong .bwt (style có {{ }} — vd URL ảnh từ settings — được phép) và comment rỗng
 * nghĩa kiểu "Updated by AI". So với scripts/guardrails-baseline.json; file nào vượt baseline thì
 * cảnh báo. Comment nêu lý do + ngày/mã ticket theo AGENTS.md KHÔNG bị tính.
 *
 * Dùng: node scripts/lint-guardrails.js [--update-baseline] [--strict]
 *   --update-baseline  ghi lại baseline theo số hiện tại (chỉ chạy khi đã chủ động giảm/chấp nhận).
 *   --strict           exit 1 khi có vượt baseline (mặc định chỉ cảnh báo).
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const baselinePath = path.join(__dirname, 'guardrails-baseline.json');
const SCAN_DIRS = ['assets', 'layouts', 'snippets', 'templates'];
const TOKEN_FILE = 'snippets/design_tokens.bwt';
// Thư viện icon SVG nội tuyến (UI-STANDARD R7, việc D07 24/10/2026): nơi DUY NHẤT được chứa path SVG icon — không đếm inlineSvg.
const ICON_LIBRARY = 'snippets/ui_icon.bwt';
// Vendor/thư viện bên thứ ba + file sinh: không sửa, không tính.
// pc-ui.css / pc-legacy-tw.css: file sinh từ Tailwind (UI-STANDARD B.5, việc D01 24/10/2026) — cỡ chữ theo thang tailwind.pc.config.js.
const VENDOR = new RegExp(
  '(^|/)(' + [
    'vendor_[^/]*', '[^/]*[.-]min\\.[^/]*', 'vue\\.global\\.prod\\.js',
    'jquery[^/]*', 'swiper\\.js\\.bwt', 'sweetalert-min\\.js\\.bwt',
    'bootstrap-datepicker\\.js\\.bwt', 'mops-tailwind\\.css',
    'pc-ui\\.css', 'pc-page-[a-z-]+\\.css', 'pc-legacy-tw\\.css',
  ].join('|') + ')$',
  'i'
);
const STYLE_FILE = /\.(css|scss\.bwt)$/i;
const MARKUP_FILE = /\.bwt$/i;

const HEX = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b/g;
const IMPORTANT = /!\s*important/gi;
const STATIC_INLINE_STYLE = /\sstyle\s*=\s*("[^"]*"|'[^']*')/gi;
const AI_COMMENT = /\b(updated|generated|modified|fixed|written|refactored|created)\s+by\s+(ai|claude|chatgpt|gpt-?\d*|gemini|copilot)\b|\bai[- ]generated\b/gi;

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

function countMetrics(rel, source) {
  const isStyle = STYLE_FILE.test(rel);
  const isMarkup = MARKUP_FILE.test(rel) && !isStyle;
  const metrics = {};
  if ((isStyle || isMarkup) && rel !== TOKEN_FILE) {
    // Bỏ entity HTML (&#123;) và id trong href="#abc" để không đếm nhầm thành mã màu.
    const cleaned = source.replace(/&#x?[0-9a-f]+;/gi, '').replace(/(href|data-target|data-bs-target|aria-controls)\s*=\s*["']#[^"']*["']/gi, '');
    metrics.hex = (cleaned.match(HEX) || []).length;
  }
  if (isStyle || isMarkup) metrics.important = (source.match(IMPORTANT) || []).length;
  if (isMarkup) {
    // R7: SVG nhúng tay ngoài ui_icon không được tăng (icon mới gọi {% include 'ui_icon' %}).
    if (rel !== ICON_LIBRARY) metrics.inlineSvg = (source.match(/<svg[\s>]/gi) || []).length;
    metrics.inlineStyle = [...source.matchAll(STATIC_INLINE_STYLE)].filter((m) => !/\{\{|\{%/.test(m[1])).length;
  }
  metrics.aiComment = (source.match(AI_COMMENT) || []).length;
  return metrics;
}

function collect() {
  const result = {};
  for (const dir of SCAN_DIRS) {
    for (const file of walk(path.join(rootDir, dir))) {
      const rel = path.relative(rootDir, file).split(path.sep).join('/');
      if (VENDOR.test(rel) || !/\.(css|bwt|js)$/i.test(rel)) continue;
      const metrics = countMetrics(rel, fs.readFileSync(file, 'utf8'));
      const nonZero = Object.fromEntries(Object.entries(metrics).filter(([, value]) => value > 0));
      if (Object.keys(nonZero).length) result[rel] = nonZero;
    }
  }
  return result;
}

/*
 * RULE CỨNG UI-2.9 (2026-10-17, .clinerules/03): cỡ chữ chỉ lấy từ token --fs-* (snippets/design_tokens.bwt).
 * Cấm font-size / font: shorthand ghi px, rem, pt, hay em phân số (<1) trong theme storefront — luôn FAIL (không
 * baseline). Cho phép: var(--fs-*) (kể cả fallback bên trong var()), clamp() chỉ gồm var()/vw, 0, inherit, 100%,
 * em ≥ 1 (icon/mũi tên tỉ lệ theo chữ cha). Ngoại lệ có chủ đích: MOPS admin (layout riêng không nạp design_tokens,
 * thang Material + bản in hoá đơn dùng pt) và vendor.
 */
const FONT_EXEMPT = /(^|\/)(mops[^/]*|page_mops_admin\.scss\.bwt|page\.mops-admin\.bwt|design_tokens\.bwt)$/i;
function fontHardcodes(rel, source) {
  const out = [];
  source.split(/\r?\n/).forEach((line, i) => {
    const decls = line.match(/(?:font-size\s*:|(?<![\w-])font\s*:)[^;{}"'`]*/gi) || [];
    for (const d of decls) {
      const noVar = d.replace(/\/\*.*?(\*\/|$)/g, '').replace(/var\([^()]*(\([^()]*\)[^()]*)*\)/g, ''); // bỏ var(--fs-x, fallback)
      const value = noVar.replace(/^[^:]*:/, '');
      const sizePart = /^\s*font-size/i.test(d) ? value : (value.split('/')[0] || '');
      const hard = /\d*\.?\d+(px|rem|pt)\b/i.test(sizePart) && !/^\s*0(px)?\s*(!important)?\s*$/i.test(sizePart);
      const fracEm = /(^|[^\d.])0?\.\d+em\b/i.test(sizePart);
      if (hard || fracEm) out.push(`${rel}:${i + 1}  ${d.trim().slice(0, 90)}`);
    }
  });
  return out;
}
const fontViolations = [];
for (const dir of SCAN_DIRS) {
  for (const file of walk(path.join(rootDir, dir))) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    if (VENDOR.test(rel) || FONT_EXEMPT.test(rel) || !/\.(css|bwt)$/i.test(rel) || /\.js\.bwt$/i.test(rel)) continue;
    fontViolations.push(...fontHardcodes(rel, fs.readFileSync(file, 'utf8')));
  }
}
if (fontViolations.length && !process.argv.includes('--update-baseline')) {
  console.error(`[lint:guardrails] FAIL — ${fontViolations.length} cỡ chữ ghi cứng (UI-2.9: dùng var(--fs-*) trong ${TOKEN_FILE}):`);
  for (const v of fontViolations.slice(0, 60)) console.error(`  ✗ ${v}`);
  process.exit(1);
}

/*
 * RULE CỨNG icon — UI-STANDARD R7 (thay UI-9 cũ, việc D07 24/10/2026): icon = SVG nội tuyến qua snippets/ui_icon.bwt;
 * Font Awesome chỉ còn ở mã cũ, gỡ dần ở đợt Tốc độ (L03). Với mã FA cũ còn lại vẫn FAIL khi: cú pháp FA cũ
 * (fas/far/fab, "fa fa-x", tên v4/v5 đã đổi ở v6); mọi nơi FAIL khi emoji/ký tự làm icon trong markup, icon dạng ảnh
 * (icon_*.png / *.gif). SVG nhúng tay ngoài ui_icon.bwt: không FAIL nhưng là chỉ số baseline "inlineSvg" — không được tăng.
 * Ngoại lệ: MOPS admin (Material Symbols, layout riêng), vendor, nội dung trong comment.
 */
const ICON_EXEMPT = /(^|\/)(mops[^/]*|page_mops_admin\.scss\.bwt|page\.mops-admin\.bwt)$/i;
const FA_LEGACY_PREFIX = /(?:class(?:Name)?\s*=\s*["'][^"']*|el\(\s*'i'\s*,\s*'|default:\s*')\b(fas|far|fab|fa)\s+fa-[a-z0-9-]+/gi;
const FA_V5_NAMES = /\bfa-(times|close|user-md|phone-alt|check-circle|shield-alt|map-marker-alt|edit|calendar-alt|info-circle|search|shopping-bag|shopping-cart|user-cog|money|sparkles|home|trash-alt|exclamation-triangle|sync|sync-alt|times-circle|question-circle|star-half-alt|tint-slash|external-link-alt)\b(?![\w-])/g;
const EMOJI_ICON = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B06}\u{2194}-\u{21FF}]/u;
// Ảnh nhãn đồ hoạ có chữ (không phải icon): lớp phủ "Đặt trước" trên ảnh SP, nhãn "Order" cạnh menu — được phép.
const IMG_ICON = /['"][^'"]*\bicon[_-](?!pre_order\.png|menu_order\.png)[a-z0-9_-]+\.(png|gif|jpe?g)['"]/i;
function stripComments(src) {
  return src
    .replace(/{%-?\s*comment\s*-?%}[\s\S]*?{%-?\s*endcomment\s*-?%}/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"\\])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));
}
const iconViolations = [];
for (const dir of SCAN_DIRS) {
  for (const file of walk(path.join(rootDir, dir))) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    if (VENDOR.test(rel) || ICON_EXEMPT.test(rel) || !/\.(css|bwt|js)$/i.test(rel)) continue;
    const lines = stripComments(fs.readFileSync(file, 'utf8')).split(/\r?\n/);
    lines.forEach((line, i) => {
      const at = `${rel}:${i + 1}`;
      if (FA_LEGACY_PREFIX.test(line)) iconViolations.push(`${at}  cú pháp FA cũ (dùng fa-solid/fa-regular/fa-brands): ${line.trim().slice(0, 80)}`);
      FA_LEGACY_PREFIX.lastIndex = 0;
      const v5 = line.match(FA_V5_NAMES);
      if (v5 && /fa-(solid|regular|brands)|class|\.fa-/.test(line)) iconViolations.push(`${at}  tên icon FA v4/v5: ${v5.join(', ')}`);
      if (/\.bwt$/i.test(rel) && EMOJI_ICON.test(line)) iconViolations.push(`${at}  emoji/ký tự làm icon (dùng {% include 'ui_icon', name: … %}): ${line.trim().slice(0, 80)}`);
      if (IMG_ICON.test(line)) iconViolations.push(`${at}  icon dạng ảnh: ${line.trim().slice(0, 80)}`);
    });
  }
}
if (iconViolations.length && !process.argv.includes('--update-baseline')) {
  console.error(`[lint:guardrails] FAIL — ${iconViolations.length} vi phạm quy tắc icon (UI-STANDARD R7: icon = ui_icon; mã Font Awesome cũ giữ cú pháp v6):`);
  for (const v of iconViolations.slice(0, 60)) console.error(`  ✗ ${v}`);
  process.exit(1);
}

/*
 * RULE CỨNG UI-1.2 / .clinerules/01 mục 2.1 (2026-10-17): khung nội dung = .container chung. FAIL khi markup tự dựng
 * khung bằng Tailwind (max-w-4xl…7xl + mx-auto + px-N), hoặc gắn max-w-N / px-N lên chính .container.
 * Cột đọc hẹp được phép: max-w-* mx-auto KHÔNG kèm px-*, đặt bên trong .container.
 */
const frameViolations = [];
for (const dir of ['snippets', 'templates', 'layouts']) {
  for (const file of walk(path.join(rootDir, dir))) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    if (!/\.bwt$/i.test(rel) || /mops/i.test(rel)) continue;
    stripComments(fs.readFileSync(file, 'utf8')).split(/\r?\n/).forEach((line, i) => {
      for (const m of line.matchAll(/class\s*=\s*"([^"{}]*)"/g)) {
        const t = m[1].split(/\s+/);
        const hasPx = t.some((c) => /^(sm:|md:|lg:)?px-\d/.test(c));
        const selfFrame = t.some((c) => /^max-w-(4|5|6|7)xl$|^max-w-screen-/.test(c)) && t.includes('mx-auto') && hasPx;
        const dirtyContainer = t.includes('container') && (hasPx || t.some((c) => /^max-w-/.test(c)));
        if (selfFrame || dirtyContainer) frameViolations.push(`${rel}:${i + 1}  ${selfFrame ? 'khung tự dựng' : '.container gắn max-w/px'}: class="${m[1].slice(0, 70)}"`);
      }
    });
  }
}
if (frameViolations.length && !process.argv.includes('--update-baseline')) {
  console.error(`[lint:guardrails] FAIL — ${frameViolations.length} khung tự dựng thay cho .container chung (.clinerules/01 2.1, UI-1.2):`);
  for (const v of frameViolations.slice(0, 40)) console.error(`  ✗ ${v}`);
  process.exit(1);
}

/* 20/11/2026 — chặn hồi quy CONTAINER-SSOT (UI-1.2). ec87393 dựng trên bản components.css cũ đã khôi phục khối
   Bootstrap .container 540/720/960/1140px + hạ SSOT về :where() ⇒ thân trang lệch mép header/footer dưới 1200px
   (fix gốc aa2ad90 bị mất). FAIL cứng nếu khối cũ quay lại, kể cả khi commit trên bản file cũ. */
const containerViolations = [];
for (const rel of ['ui-src/css/components.css', 'assets/pc-ui.css']) {
  const file = path.join(rootDir, rel);
  if (!fs.existsSync(file)) continue;
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  if (!/\.pc-site-v3 \.container\s*\{/.test(css)) containerViolations.push(`${rel}: thiếu rule SSOT ".pc-site-v3 .container{…}" (độ ưu tiên 0,2,0)`);
  if (/:where\(\.pc-site-v3\)\s*\.container/.test(css)) containerViolations.push(`${rel}: SSOT bị hạ về ":where(.pc-site-v3) .container" (0,1,0) — thua khối Bootstrap/global_core .container (540–1140px) nạp sau`);
  // Các khối .container cũ (vendor bootstrap, global_core) chỉ có độ ưu tiên 0,1,0 nên vô hại khi SSOT giữ 0,2,0.
}
if (containerViolations.length && !process.argv.includes('--update-baseline')) {
  console.error(`[lint:guardrails] FAIL — CONTAINER-SSOT bị hồi quy (.clinerules/01 2.1, UI-1.2; xem aa2ad90):`);
  for (const v of containerViolations) console.error(`  ✗ ${v}`);
  process.exit(1);
}

/* 20/11/2026 — phân trang dùng chung 1 mẫu (chủ dự án yêu cầu). Từng có 5 bản tự dựng (paginate-pages, collection-paginate-pages,
   JS ở page_thuong_hieu / page_skinhealthy_services / blog.truoc-va-sau). Chỉ snippets/ui_pagination.bwt được đọc paginate.parts
   hay in <nav aria-label="Phân trang…"> hoặc dựng nút số trang bằng JS (createPageBtn / « Trước / Sau » — page_hoat_chat chép bản cũ, 20/11); nơi khác include 'ui_pagination' (pg_mode link | ajax | js). MOPS admin là ngoại lệ. */
const paginationViolations = [];
for (const dir of ['snippets', 'templates', 'layouts']) {
  for (const file of walk(path.join(rootDir, dir))) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    if (!/\.bwt$/i.test(rel) || /mops/i.test(rel) || rel === 'snippets/ui_pagination.bwt') continue;
    stripComments(fs.readFileSync(file, 'utf8')).split(/\r?\n/).forEach((line, i) => {
      if (/paginate\.parts|aria-label\s*=\s*["']Phân trang|createPageBtn|« Trước|Sau »/.test(line)) paginationViolations.push(`${rel}:${i + 1}  tự dựng phân trang — dùng {% include 'ui_pagination' %}`);
    });
  }
}
if (paginationViolations.length && !process.argv.includes('--update-baseline')) {
  console.error(`[lint:guardrails] FAIL — ${paginationViolations.length} chỗ tự dựng phân trang (chỉ dùng snippets/ui_pagination.bwt):`);
  for (const v of paginationViolations) console.error(`  ✗ ${v}`);
  process.exit(1);
}

const current = collect();
const totals = {};
for (const metrics of Object.values(current)) {
  for (const [key, value] of Object.entries(metrics)) totals[key] = (totals[key] || 0) + value;
}

if (process.argv.includes('--update-baseline')) {
  fs.writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
  console.log(`[lint:guardrails] Đã ghi baseline (${Object.keys(current).length} file):`, totals);
  process.exit(0);
}

const baseline = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : {};
const regressions = [];
for (const [file, metrics] of Object.entries(current)) {
  for (const [key, value] of Object.entries(metrics)) {
    const allowed = (baseline[file] && baseline[file][key]) || 0;
    if (value > allowed) regressions.push(`${file}: ${key} ${allowed} → ${value} (+${value - allowed})`);
  }
}

const LABELS = { inlineSvg: 'SVG nhúng tay', hex: 'hex hardcode', important: '!important', inlineStyle: 'style="" tĩnh', aiComment: 'comment AI rỗng' };
console.log('[lint:guardrails] Tổng hiện tại:', Object.entries(totals).map(([k, v]) => `${LABELS[k] || k} ${v}`).join(', '));
if (!regressions.length) {
  console.log('[lint:guardrails] PASS — không có vi phạm mới so với baseline.');
  process.exit(0);
}
console.warn(`[lint:guardrails] CẢNH BÁO — ${regressions.length} chỉ số vượt baseline (code mới nên dùng token trong ${TOKEN_FILE}, class thay cho style="", tránh !important):`);
for (const regression of regressions) console.warn(`  ! ${regression}`);
process.exit(process.argv.includes('--strict') ? 1 : 0);
