#!/usr/bin/env node
/*
 * lint-duplicates.mjs — 06/12/2026 (chủ dự án: «kiểm tra những template trùng lặp, giống nhau nội dung thì viết
 * chung component tái sử dụng trong snippets»).
 * Dò khối mã .bwt trùng nhau giữa các file (layouts/templates/snippets): chuẩn hoá từng dòng (bỏ thụt lề, dòng trống,
 * comment Liquid/HTML), băm cửa sổ trượt WINDOW dòng, gom các vị trí cùng mã băm rồi nối thành khối dài nhất.
 * In danh sách khối trùng xếp theo số dòng ⇒ ứng viên tách thành snippet dùng chung.
 * Dùng: node scripts/lint-duplicates.mjs [--min 12] [--max-blocks 0] [--top 30]
 *   --max-blocks N : quá N khối trùng ⇒ exit 1 (mặc định 0 = chỉ báo cáo, không chặn).
 */
import fs from 'node:fs';
import path from 'node:path';

const DIRS = ['layouts', 'templates', 'snippets'];
function arg(name, def) {
  const i = process.argv.indexOf(name);
  if (i === -1) return def;
  return Number(process.argv[i + 1]);
}
const WINDOW = arg('--min', 12);
const MAX_BLOCKS = arg('--max-blocks', 0);
const TOP = arg('--top', 30);
const OPEN_COMMENT = /\{%-{0,1}\s*comment\s*-{0,1}%\}/;
const END_COMMENT = /\{%-{0,1}\s*endcomment\s*-{0,1}%\}/;
const TRIVIAL = /^(<\/\w+>|\{%-{0,1}\s*end\w+\s*-{0,1}%\}|[{}();,])$/;

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.bwt')) yield p;
  }
}

/** Dòng có nghĩa: { text chuẩn hoá, line gốc }. Bỏ khối comment Liquid, comment HTML 1 dòng, dòng chỉ là thẻ đóng. */
function meaningful(src) {
  const out = [];
  let inComment = false;
  src.split('\n').forEach((raw, i) => {
    const t = raw.trim().replace(/\s+/g, ' ');
    if (OPEN_COMMENT.test(t)) inComment = true;
    const htmlComment = t.startsWith('<!--') && t.endsWith('-->');
    const skip = inComment || !t || htmlComment || TRIVIAL.test(t);
    if (END_COMMENT.test(t)) inComment = false;
    if (!skip) out.push({ text: t, line: i + 1 });
  });
  return out;
}

const files = [];
for (const d of DIRS) {
  for (const f of walk(d)) files.push({ file: f.split(path.sep).join('/'), lines: [] });
}
for (const f of files) f.lines = meaningful(fs.readFileSync(f.file, 'utf8'));

// mã băm cửa sổ → danh sách [fileIdx, vị trí]
const index = new Map();
files.forEach((f, fi) => {
  for (let i = 0; i + WINDOW <= f.lines.length; i++) {
    const key = f.lines.slice(i, i + WINDOW).map((l) => l.text).join('\n');
    if (!index.has(key)) index.set(key, []);
    index.get(key).push([fi, i]);
  }
});

// nối các cửa sổ liên tiếp thành khối dài nhất, chỉ xét cặp file khác nhau
const seen = new Set();
const blocks = [];
for (const hits of index.values()) {
  if (hits.length < 2) continue;
  const [fa, ia] = hits[0];
  for (const [fb, ib] of hits.slice(1)) {
    if (fa === fb || seen.has(fa + ':' + ia + '|' + fb + ':' + ib)) continue;
    const A = files[fa].lines;
    const B = files[fb].lines;
    let len = WINDOW;
    while (ia + len < A.length && ib + len < B.length && A[ia + len].text === B[ib + len].text) len++;
    for (let k = 0; k <= len - WINDOW; k++) seen.add(fa + ':' + (ia + k) + '|' + fb + ':' + (ib + k));
    blocks.push({ len, a: files[fa].file + ':' + A[ia].line, b: files[fb].file + ':' + B[ib].line,
      head: A[ia].text.slice(0, 80) });
  }
}

blocks.sort((x, y) => y.len - x.len);
const total = blocks.reduce((s, b) => s + b.len, 0);
console.log('lint:duplicates — cửa sổ ' + WINDOW + ' dòng có nghĩa, ' + files.length + ' file .bwt');
for (const b of blocks.slice(0, TOP)) {
  console.log(String(b.len).padStart(4) + ' dòng  ' + b.a + '  ==  ' + b.b);
  console.log('      ' + b.head);
}
console.log('Tổng: ' + blocks.length + ' khối trùng, ' + total + ' dòng lặp.');
if (MAX_BLOCKS > 0 && blocks.length > MAX_BLOCKS) {
  const msg = blocks.length + ' khối > ngưỡng ' + MAX_BLOCKS + ' — tách thành snippet dùng chung.';
  console.error('lint:duplicates: ' + msg);
  process.exit(1);
}
