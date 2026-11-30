#!/usr/bin/env node
/*
  scripts/purge-pc-css.mjs — bước cuối của `npm run build:pc` (30/11/2026, tối ưu tải trang).
  Vì sao: assets/pc-ui.css ~948 KB vì ui-src/css/components.css (1,1 MB) chứa CSS cũ (Bootstrap 4 + SCSS theme cũ)
  mà phần lớn selector không còn class nào trong template. Script gỡ những SELECTOR mà ít nhất một class/id
  không xuất hiện ở bất kỳ file nguồn nào (layouts, templates, snippets, assets/*.js|*.bwt). Giữ nguyên:
  - @font-face, @keyframes, :root, thẻ HTML thuần, selector không có class/id;
  - class của utility Tailwind (có ':' '[' '\' '/' …) — Tailwind JIT đã tự lọc theo nội dung;
  - class trong SAFELIST (JS/ứng dụng bên thứ ba/Sapo sinh ra lúc chạy, trạng thái thêm bằng classList).
  Chạy: node scripts/purge-pc-css.mjs [assets/pc-ui.css] [--report]
*/
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';

const file = process.argv.find((a, i) => i >= 2 && !a.startsWith('--')) || 'assets/pc-ui.css';
const report = process.argv.includes('--report');
const ROOTS = ['layouts', 'templates', 'snippets', 'assets', 'configs/settings_data.json'];
const EXT = /\.(bwt|js|mjs|json|html|liquid)$/i;

/* Class sinh lúc chạy / bên thứ ba / Sapo — KHÔNG được gỡ dù không thấy trong nguồn. */
const SAFELIST = [
  /^swiper/, /^slick/, /^lazy/, /^loaded$/, /^loading$/, /^error$/, /^fancybox/, /^lg-/, /^mfp-/, /^owl-/,
  /^ui-/, /^datepicker/, /^ab-/, /^sapo/, /^bizweb/, /^pagination/, /^page-item/, /^page-link/, /^pagenav/,
  /^modal/, /^fade$/, /^show$/, /^in$/, /^collapse/, /^collapsing$/, /^open$/, /^active$/, /^disabled$/, /^selected$/,
  /^is-/, /^has-/, /^js-/, /^no-/, /^was-validated$/, /^invalid/, /^valid/, /^checked$/, /^focus/, /^hover/,
  /^tooltip/, /^popover/, /^bs-/, /^arrow$/, /^product-review/, /^review/, /^rating/, /^star/, /^ProductReviews/i,
  /^afw/, /^opacity_menu$/, /^body_/, /^noscroll$/,
  /^clearfix$/, /^sr-only$/, /^hidden$/, /^visible$/, /^invisible$/,
];

const walk = (dir, out) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXT.test(e.name) && !/^pc-ui\.css$/.test(e.name) && !/^(mops-|jquery|swiper\.js|vue\.|lazy\.js|sweetalert|bootstrap-datepicker|tabletop|skin-(onnx|cv|liqa|mst|deid))/.test(e.name)) out.push(p);
  }
};
const files = [];
ROOTS.forEach((r) => (fs.existsSync(r) && fs.statSync(r).isFile() ? files.push(r) : walk(r, files)));
const tokens = new Set();
const dynPrefixes = new Set(); // tiền tố class ghép động: pc-news-{{ style }}, 'pc-x-' + y, `pc-x-${y}`
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8')
    .replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  for (const m of txt.matchAll(/([A-Za-z_][\w-]*[-_])(?=\{\{|\{%|['"`]\s*\+|\$\{)/g)) dynPrefixes.add(m[1]);
  for (const m of txt.matchAll(/-?[A-Za-z_][\w-]*/g)) { tokens.add(m[0]); if (m[0][0] === '-') tokens.add(m[0].slice(1)); }
}
const known = (name) => tokens.has(name) || [...dynPrefixes].some((p) => name.startsWith(p)) || SAFELIST.some((re) => re.test(name));
const special = (name) => /[:[\]\/%!.@()]/.test(name);

const css = fs.readFileSync(file, 'utf8');
const before = Buffer.byteLength(css);
const root = postcss.parse(css);
let removedSel = 0;
const removedList = [];
const processor = selectorParser((sels) => {
  sels.each((sel) => {
    let ok = true;
    sel.walk((n) => {
      let q = n.parent; while (q && q.type !== 'selector') q = q.parent;
      if (q && q !== sel) return; // class nằm trong :not()/:where()/:is() không quyết định việc gỡ selector
      if ((n.type === 'class' || n.type === 'id') && !special(n.value) && !known(n.value)) ok = false;
    });
    if (!ok) { removedSel++; if (process.env.PURGE_LOG) removedList.push(sel.toString().trim()); sel.remove(); }
  });
});
root.walkRules((rule) => {
  let p = rule.parent;
  while (p && p.type !== 'root') {
    if (p.type === 'atrule' && /keyframes|font-face|page/i.test(p.name)) return;
    p = p.parent;
  }
  if (!/[.#]/.test(rule.selector)) return;
  try { rule.selector = processor.processSync(rule.selector); } catch { return; }
  if (!rule.selector.trim()) rule.remove();
});
/* gỡ at-rule rỗng (lặp cho đến khi hết) */
let again = true;
while (again) {
  again = false;
  root.walkAtRules((a) => {
    if (/^(media|supports|layer|container)$/i.test(a.name) && a.nodes && a.nodes.length === 0) { a.remove(); again = true; }
  });
}
const out = root.toString();
fs.writeFileSync(file, out);
const after = Buffer.byteLength(out);
if (process.env.PURGE_LOG) fs.writeFileSync(process.env.PURGE_LOG, JSON.stringify(removedList));
console.log(`purge-pc-css: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB (-${(100 - (after / before) * 100).toFixed(1)}%), gỡ ${removedSel} selector; quét ${files.length} file, ${tokens.size} token.`);
