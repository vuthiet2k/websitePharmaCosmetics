#!/usr/bin/env node
/*
  scripts/build-pc-pages.mjs — biên dịch CSS đặc thù theo trang từ ui-src/css/pages/*.css
  sang assets/pc-page-*.css (phẳng SCSS + purge selector + CleanCSS Level 2 + rem→px cho .pc-*).
  Các file này chỉ nạp có điều kiện trong layouts/theme.bwt & layouts/chat.bwt.
*/
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { collectTokens, purgeAndOptimizeCss } from './purge-pc-css.mjs';

// 09/12/2026: file trang dùng @apply (home.css, product.css) phải qua Tailwind trước khi purge —
// trước đó @apply bị chép thô ra pc-page-*.css, trình duyệt bỏ qua ⇒ mất định dạng hero trang chủ.
const pcTailwindConfig = createRequire(import.meta.url)('../tailwind.pc.config.js');

const PAGES_DIR = 'ui-src/css/pages';
const OUT_DIR = 'assets';
const REM_RE = new RegExp('(^|[^\\w.-])(-?\\d*\\.?\\d+)rem\\b', 'g');

function remToPx(val) {
  return val.replace(REM_RE, (_, pre, n) => `${pre}${+(parseFloat(n) * 16).toFixed(3)}px`);
}

function fixPcRemToPx(css) {
  const root = postcss.parse(css);
  root.walkRules((rule) => {
    if (!rule.selector.includes('.pc-')) return;
    rule.walkDecls((d) => {
      const next = remToPx(d.value);
      if (next !== d.value) d.value = next;
    });
  });
  return root.toString();
}

if (!fs.existsSync(PAGES_DIR)) process.exit(0);

const tokenSet = collectTokens();
const entries = fs.readdirSync(PAGES_DIR).filter((f) => f.endsWith('.css')).sort();
let totalBefore = 0;
let totalAfter = 0;

for (const name of entries) {
  const srcPath = path.join(PAGES_DIR, name);
  const raw = fs.readFileSync(srcPath, 'utf8');
  const before = Buffer.byteLength(raw);
  const src = raw.includes('@apply')
    ? (await postcss([tailwindcss(pcTailwindConfig)]).process(raw, { from: srcPath })).css
    : raw;
  const { out: purged, removedSel } = purgeAndOptimizeCss(src, tokenSet);
  const out = fixPcRemToPx(purged);
  const outName = `pc-page-${name}`;
  fs.writeFileSync(path.join(OUT_DIR, outName), out, 'utf8');
  const after = Buffer.byteLength(out);
  totalBefore += before;
  totalAfter += after;
  const kb1 = (before / 1024).toFixed(1).padStart(6);
  const kb2 = (after / 1024).toFixed(1).padStart(5);
  console.log(`  ${outName.padEnd(24)} ${kb1} KB → ${kb2} KB (gỡ ${removedSel} sel)`);
}

const sum1 = (totalBefore / 1024).toFixed(0);
const sum2 = (totalAfter / 1024).toFixed(0);
console.log(`build-pc-pages: ${entries.length} gói trang, ${sum1} KB → ${sum2} KB.`);
