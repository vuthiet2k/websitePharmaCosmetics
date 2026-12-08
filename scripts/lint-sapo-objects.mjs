#!/usr/bin/env node
/*
 * lint-sapo-objects.mjs — 06/12/2026 (chủ dự án: «check lại toàn bộ logic sapo… đảm bảo hiện data chuẩn nhất»).
 * Đối chiếu mọi thuộc tính object Liquid dùng trong layouts/templates/snippets với tài liệu Sapo
 * (scripts/sapo-objects.json, lấy từ support.sapo.vn/<object>-object). Chỉ xét thẻ {{ }} / {% %}.
 * Thuộc tính KHÔNG có trong tài liệu ⇒ in ra kèm số lần dùng + vị trí đầu tiên để xác nhận bằng audit-sapo-live.mjs
 * (tài liệu Sapo thiếu một số thuộc tính chạy thật, vd product.title, product.metafields ⇒ chỉ cảnh báo, không chặn).
 * Dùng: node scripts/lint-sapo-objects.mjs [--all]   (--all: in cả vị trí của mọi lần dùng)
 */
import fs from 'node:fs';
import path from 'node:path';

const DOC = JSON.parse(fs.readFileSync(new URL('./sapo-objects.json', import.meta.url), 'utf8'));
const DIRS = ['layouts', 'templates', 'snippets'];
const SHOW_ALL = process.argv.includes('--all');
// tên biến vòng lặp quen dùng ⇒ object Sapo tương ứng (null = bỏ qua vì không chắc kiểu)
const ALIAS = { item: null };
const ROOTS = Object.keys(DOC).filter((k) => !k.startsWith('_'));

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.bwt')) yield p;
  }
}

/** Các đoạn Liquid ({{ }} và {% %}) kèm vị trí, bỏ khối comment/raw và nội dung chuỗi. */
function liquidChunks(src) {
  const out = [];
  const re = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g;
  let m;
  let skip = false;
  while ((m = re.exec(src))) {
    const t = m[0];
    if (/^\{%-{0,1}\s*(comment|raw)\b/.test(t)) { skip = true; continue; }
    if (/^\{%-{0,1}\s*end(comment|raw)\b/.test(t)) { skip = false; continue; }
    if (!skip) out.push({ text: t.replace(/'[^']*'|"[^"]*"/g, "''"), index: m.index });
  }
  return out;
}

const found = new Map(); // "root.prop" → { n, at: [] }
for (const dir of DIRS) {
  for (const file of walk(dir)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = file.split(path.sep).join('/');
    for (const c of liquidChunks(src)) {
      const re = /(^|[^\w.\]])([a-z_]+)\.([a-z_][a-z0-9_]*)/g;
      let m;
      while ((m = re.exec(c.text))) {
        const root = m[2] in ALIAS ? ALIAS[m[2]] : m[2];
        if (!root || !ROOTS.includes(root) || DOC[root].includes(m[3])) continue;
        const key = root + '.' + m[3];
        if (key in (DOC._verified_live || {})) continue;
        const line = src.slice(0, c.index).split('\n').length;
        if (!found.has(key)) found.set(key, { n: 0, at: [] });
        const f = found.get(key);
        f.n++;
        f.at.push(rel + ':' + line);
      }
    }
  }
}

const rows = [...found.entries()].sort((a, b) => b[1].n - a[1].n);
console.log('lint:sapo-objects — ' + rows.length + ' thuộc tính không có trong tài liệu Sapo');
for (const [key, f] of rows) {
  console.log(String(f.n).padStart(5) + '  ' + key.padEnd(42) + (SHOW_ALL ? f.at.join(', ') : f.at[0]));
}
console.log('Cảnh báo, không chặn build — xác nhận dữ liệu thật bằng: npm run audit:sapo-live');
