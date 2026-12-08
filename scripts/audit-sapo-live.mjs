#!/usr/bin/env node
/*
 * audit-sapo-live.mjs — 06/12/2026 (chủ dự án: «check lại toàn bộ logic sapo… đảm bảo hiện data chuẩn nhất»).
 * Kiểm tra DỮ LIỆU THẬT trên site Sapo đang chạy (chỉ đọc, GET): so cái theme in ra với nguồn chuẩn của Sapo
 * (/<handle>.js = JSON sản phẩm do Sapo trả). Không phỏng đoán — mọi kết luận dựa trên phản hồi thật.
 *   P  trang chính: HTTP 200, không «Liquid error» / «Lỗi giao diện».
 *   D  trang SP: H1 = tên SP, giá in = giá biến thể đầu, giá gạch chỉ hiện khi compare_at_price > price, mã SKU đúng.
 *   C  thẻ SP ở danh mục: tên + giá trên thẻ khớp JSON.
 *   S  tìm kiếm cụm name:("…"): mọi SP trang 1 và trang 2 (view=data như doSearch) có cụm trong tên.
 * Dùng: node scripts/audit-sapo-live.mjs [--base https://pharmacosmetics-vn.com] [--n 12] [--kw "dầu tẩy trang"]
 * Exit 1 nếu có mục FAIL.
 */
function arg(name, def) {
  const i = process.argv.indexOf(name);
  if (i === -1) return def;
  return process.argv[i + 1];
}
const BASE = arg('--base', 'https://pharmacosmetics-vn.com').replace(/\/+$/, '');
const N = Number(arg('--n', 12));
const KW = arg('--kw', 'dầu tẩy trang');
const PAGES = ['/', '/collections/all', '/search?query=serum&type=product', '/tin-tuc', '/cart',
  '/account/login', '/dat-lich-tu-van', '/adapalene'];
// trong 1 thẻ: link tên SP rồi phần giá (class text-price, hoặc link «Liên hệ» class text-sale khi giá 0)
const CARD_RE = new RegExp('<h3[^>]*>\\s*<a[^>]+href="(/[^"#]+)"[^>]*>([\\s\\S]*?)</a>'
  + '[\\s\\S]*?(?:text-price|text-sale)[^>]*>([^<]*)<');
const NAME_RE = /<h3[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/g;
const LIQUID_ERR = /Liquid error|Liquid syntax error|Lỗi giao diện/i;

const fails = [];
let passes = 0;
function check(code, ok, msg) {
  if (ok) passes++;
  else fails.push(code + '  ' + msg);
}
async function get(path) {
  const r = await fetch(BASE + path, { headers: { 'User-Agent': 'theme-audit' } });
  return { status: r.status, text: await r.text() };
}
const digits = (s) => String(s || '').replace(/[^\d]/g, '');
const ENT = { amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ', '#39': "'" };
function decode(s) {
  return s.replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+|#39);/g, (m, n) => ENT[n] || m);
}
const clean = (s) => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Giá 0 ⇒ theme in «Liên hệ» (quy ước cửa hàng); còn lại so đúng chữ số. */
function priceOk(text, price) {
  if (!price) return /liên hệ/i.test(text);
  return digits(text) === String(price);
}
function firstMatch(html, re) {
  const m = html.match(re);
  if (!m) return '';
  return clean(m[1]);
}

async function auditPages() {
  for (const p of PAGES) {
    const r = await get(p);
    const bad = LIQUID_ERR.test(r.text);
    let msg = p + ' → HTTP ' + r.status;
    if (bad) msg += ' + lỗi Liquid';
    check('P', r.status === 200 && !bad, msg);
  }
}

async function auditProduct(handle) {
  const [js, page] = await Promise.all([get(handle + '.js'), get(handle)]);
  if (js.status !== 200) return check('D', false, handle + ' — .js HTTP ' + js.status);
  const p = JSON.parse(js.text);
  const v = p.variants.find((x) => x.available) || p.variants[0];
  const html = page.text;
  const h1 = firstMatch(html, /<h1[^>]*>([\s\S]*?)<\/h1>/);
  check('D', h1 === clean(p.name), handle + ' H1 «' + h1 + '» ≠ tên «' + clean(p.name) + '»');
  const shownText = firstMatch(html, /class="price product-price"[^>]*>([\s\S]*?)<\/span>/);
  check('D', priceOk(shownText, v.price), handle + ' giá in «' + shownText + '» ≠ Sapo ' + v.price);
  const oldShown = digits(firstMatch(html, /class="old-price[^"]*"[^>]*>[\s\S]*?(\d[\d.]*\s*₫)/));
  if (v.compare_at_price && v.compare_at_price > v.price) {
    check('D', oldShown === String(v.compare_at_price), handle + ' giá gạch ' + oldShown + ' ≠ ' + v.compare_at_price);
  }
  if (v.sku) check('D', html.includes(v.sku), handle + ' thiếu SKU ' + v.sku);
  const stock = firstMatch(html, /class="a-stock"[^>]*>([\s\S]*?)<\/span>/);
  if (stock && p.available) check('D', stock === 'Còn hàng', handle + ' còn hàng nhưng in «' + stock + '»');
}

async function auditCards(listPath) {
  const html = (await get(listPath)).text;
  // mỗi thẻ = 1 <article> (ui_product_card) ⇒ cắt theo article để giá không lấn sang thẻ kế
  const cards = html.split('<article').slice(1).map((a) => a.match(CARD_RE)).filter(Boolean);
  for (const [, href, name, price] of cards.slice(0, N)) {
    const js = await get(href + '.js');
    if (js.status !== 200) { check('C', false, href + ' .js HTTP ' + js.status); continue; }
    const p = JSON.parse(js.text);
    check('C', clean(name) === clean(p.name), href + ' tên thẻ «' + clean(name) + '» ≠ «' + clean(p.name) + '»');
    check('C', priceOk(clean(price), p.price), href + ' giá thẻ «' + clean(price) + '» ≠ ' + p.price);
  }
  return [...new Set(cards.map((c) => c[1]))];
}

async function auditSearch() {
  const q = encodeURIComponent('name:("' + KW + '")');
  const kw = KW.toLowerCase();
  for (const path of ['/search?type=product&query=' + q, '/search?q=' + q + '&page=2&view=data']) {
    const names = [...(await get(path)).text.matchAll(NAME_RE)].map((m) => clean(m[1]));
    const off = names.filter((n) => !n.toLowerCase().includes(kw));
    check('S', off.length === 0, path + ' — ' + off.length + '/' + names.length + ' SP không chứa «' + KW + '»');
  }
}

await auditPages();
const handles = await auditCards('/collections/all');
for (const h of handles.slice(0, N)) await auditProduct(h);
await auditSearch();

console.log('audit:sapo-live ' + BASE + ' — PASS ' + passes + ' · FAIL ' + fails.length);
for (const f of fails) console.log('  FAIL ' + f);
process.exit(fails.length ? 1 : 0);
