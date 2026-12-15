#!/usr/bin/env node
// lint-css-route.mjs (13/12/2026) — Template-to-CSS Mapping Guard.
// Sự cố /dich-vu: template collection.lieu-trinh dùng class lt-* chỉ có trong pc-page-product.css, nhưng
// layouts/theme.bwt chỉ nạp gói đó khi template chứa "product" ⇒ trang lên Sapo mất CSS dù build local xanh.
// Script mô phỏng điều kiện nạp pc-page-*.css trong theme.bwt cho từng template, gom class mà template (kèm
// các snippet nó include) dùng, rồi báo class CHỈ có trong gói KHÔNG được nạp (không có ở pc-ui.css).
// So với scripts/css-route-baseline.json: phát sinh cặp template/class mới ⇒ FAIL.
// Dùng: node scripts/lint-css-route.mjs [--update-baseline]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'scripts', 'css-route-baseline.json');
const LIQ_COMMENT = /\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g;
const RULE_RE = /\{%-?\s*if (.+?)\s*-?%\}\s*\{\{\s*'(pc-page-[a-z-]+\.css)'/g;

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function classesInCss(css) {
  const out = new Set();
  for (const m of css.matchAll(/\.([A-Za-z][\w-]*)/g)) out.add(m[1]);
  return out;
}

// Gom danh sách tổ hợp class theo từng selector để tránh báo giả rule gắn ancestor trang khác (vd .main-cart-page .x).
function selectorsInCss(css) {
  const map = new Map();
  const root = postcss.parse(css);
  root.walkRules((rule) => {
    for (const sel of rule.selector.split(',')) {
      const cls = [...sel.matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]);
      if (cls.length === 0) continue;
      const set = new Set(cls);
      for (const c of set) {
        if (!map.has(c)) map.set(c, []);
        map.get(c).push(set);
      }
    }
  });
  return map;
}

function loadBundles() {
  const bundles = {};
  const bundleSets = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'assets'))) {
    if (!/^pc-page-[a-z-]+\.css$/.test(f)) continue;
    const css = read(`assets/${f}`);
    bundles[f] = selectorsInCss(css);
    bundleSets[f] = classesInCss(css);
  }
  return { bundles, bundleSets, base: classesInCss(read('assets/pc-ui.css')) };
}

// Mỗi luật: danh sách vế "or". Vế alias chỉ khớp template gốc (vd page / collection),
// KHÔNG khớp mọi page.* / collection.*.
function loadRules() {
  const theme = read('layouts/theme.bwt').replace(LIQ_COMMENT, '');
  return [...theme.matchAll(RULE_RE)].map((m) => ({ css: m[2], parts: m[1].split(/\s+or\s+/) }));
}

function partMatches(part, tpl) {
  let m = part.match(/template contains '([^']+)'/);
  if (m) return tpl.includes(m[1]);
  m = part.match(/template == '([^']+)'/);
  if (m) return tpl === m[1];
  m = part.match(/^(collection|page|blog|article)\.alias/);
  if (m) return tpl === m[1];
  return false;
}

function bundlesFor(tpl, rules) {
  return rules.filter((r) => r.parts.some((p) => partMatches(p.trim(), tpl))).map((r) => r.css);
}

function expandIncludes(src, seen) {
  let out = src;
  for (const m of src.matchAll(/include\s+['"]([a-zA-Z0-9_-]+)['"]/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const rel = `snippets/${m[1]}.bwt`;
    if (fs.existsSync(path.join(ROOT, rel))) out += expandIncludes(read(rel).replace(LIQ_COMMENT, ''), seen);
  }
  return out;
}

function classesInMarkup(src) {
  const out = new Set();
  for (const m of src.matchAll(/class\s*=\s*["']([^"']*)["']/g)) {
    for (const tok of m[1].replace(/\{[{%][\s\S]*?[}%]\}/g, ' ').split(/\s+/)) {
      if (/^[a-zA-Z][a-zA-Z0-9_-]+$/.test(tok)) out.add(tok);
    }
  }
  return out;
}

function listTemplates(dir, acc = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) listTemplates(rel, acc);
    else if (e.name.endsWith('.bwt')) acc.push(rel);
  }
  return acc;
}

function templateName(rel) {
  return rel.replace(/^templates\//, '').replace(/\.bwt$/, '').replace('/', '.');
}

function bundleMatchesClass(selMap, cls, used) {
  const groups = selMap.get(cls);
  if (!groups) return false;
  return groups.some((set) => [...set].every((k) => used.has(k)));
}

function audit() {
  const { bundles, bundleSets, base } = loadBundles();
  const rules = loadRules();
  const findings = {};
  for (const rel of listTemplates('templates')) {
    const tpl = templateName(rel);
    const src = expandIncludes(read(rel).replace(LIQ_COMMENT, ''), new Set());
    const used = classesInMarkup(src);
    const have = new Set(base);
    for (const b of bundlesFor(tpl, rules)) for (const c of bundleSets[b]) have.add(c);
    const miss = [];
    for (const c of used) {
      if (have.has(c)) continue;
      const owners = Object.keys(bundles).filter((b) => bundleMatchesClass(bundles[b], c, used));
      if (owners.length) miss.push(`${c} (${owners.join(', ')})`);
    }
    if (miss.length) findings[tpl] = miss.sort();
  }
  return findings;
}

function main() {
  const findings = audit();
  if (process.argv.includes('--update-baseline')) {
    fs.writeFileSync(BASELINE, `${JSON.stringify(findings, null, 2)}\n`);
    console.log(`lint:css-route: đã ghi baseline (${Object.keys(findings).length} template)`);
    return;
  }
  const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
  const fresh = [];
  for (const [tpl, list] of Object.entries(findings)) {
    const known = new Set(baseline[tpl] || []);
    for (const item of list) if (!known.has(item)) fresh.push(`${tpl}: ${item}`);
  }
  if (fresh.length) {
    console.error(`lint:css-route FAIL — ${fresh.length} class nằm trong gói pc-page-*.css KHÔNG được nạp:`);
    fresh.slice(0, 30).forEach((f) => console.error(`  x ${f}`));
    console.error('  ⇒ thêm điều kiện nạp gói trong layouts/theme.bwt hoặc chuyển rule sang pc-ui.css.');
    process.exit(1);
  }
  const total = Object.values(findings).reduce((n, l) => n + l.length, 0);
  console.log(`lint:css-route: OK (0 vi phạm mới; ${total} mục đã biết trong baseline)`);
}

main();
