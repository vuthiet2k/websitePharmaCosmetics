#!/usr/bin/env node
/*
 * lint-dotliquid.mjs — 06/12/2026 (chủ dự án: «harness quản lý được những mục này không… lỗi nghiêm trọng»).
 * Sự cố: /adapalene trên Sapo báo «sai cú pháp liquid» vì comment có chữ {% paginate %}. Local (LiquidJS) bỏ qua
 * nội dung comment, còn Sapo (DotLiquid) vẫn phân tích thẻ trong comment ⇒ lỗi toàn trang, local không thấy.
 * Kiểm tra tĩnh các bẫy DotLiquid trên mọi file .bwt (layouts/templates/snippets):
 *   L1  thẻ {% %} / {{ }} nằm trong {% comment %}
 *   L2  thẻ khối mở/đóng không khớp (if/unless/for/case/capture/paginate/form/comment/raw)
 *   L3  {% paginate %} thiếu đối tượng phân trang
 *   L4  filter slice (Sapo .NET lỗi TakeIterator — dùng '§' + contains)
 * Quét bằng indexOf (không regex lười) cho dễ đọc. Lỗi ⇒ exit 1 (chặn build:sapo).
 */
import fs from 'node:fs';
import path from 'node:path';

const DIRS = ['layouts', 'templates', 'snippets'];
const BLOCKS = ['if', 'unless', 'for', 'case', 'capture', 'paginate', 'form', 'comment', 'raw', 'tablerow'];

function lineOf(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

/** Trả về danh sách thẻ {% … %}: { name, args, start, end }. */
function scanTags(src) {
  const tags = [];
  let pos = src.indexOf('{%');
  while (pos !== -1) {
    const close = src.indexOf('%}', pos + 2);
    if (close === -1) break;
    const body = src.slice(pos + 2, close).replace(/^-/, '').replace(/-$/, '').trim();
    const name = body.split(/\s+/)[0] || '';
    tags.push({ name, args: body.slice(name.length).trim(), start: pos, end: close + 2 });
    pos = src.indexOf('{%', close + 2);
  }
  return tags;
}

function lintFile(src, report) {
  const stack = [];
  for (const t of scanTags(src)) {
    const top = stack[stack.length - 1];
    const line = lineOf(src, t.start);
    if (top && top.name === 'comment' && t.name !== 'endcomment') {
      report('L1', line, 'thẻ Liquid trong comment (DotLiquid vẫn phân tích): {% ' + t.name + ' %}');
    }
    if (top && top.name === 'raw' && t.name !== 'endraw') continue;
    if (t.name === 'paginate' && !t.args) report('L3', line, '{% paginate %} thiếu đối tượng phân trang');
    // Cảnh báo (không chặn): đang chạy được trên Sapo nhưng dễ vỡ khi sửa.
    if (/\|\s*slice\b/.test(t.args)) report('W4', line, 'filter slice — dễ lỗi TakeIterator, ưu tiên § + contains');
    if (t.name === 'comment') {
      const endAt = src.indexOf('endcomment', t.end);
      const inner = src.slice(t.end, endAt === -1 ? src.length : endAt);
      if (inner.includes('{{')) report('W1', line, 'biến {{ }} trong comment — DotLiquid vẫn phân tích, giữ hợp lệ');
    }
    if (BLOCKS.includes(t.name)) {
      stack.push({ name: t.name, line });
    } else if (t.name.startsWith('end') && BLOCKS.includes(t.name.slice(3))) {
      const open = stack.pop();
      if (!open) report('L2', line, '{% ' + t.name + ' %} không có thẻ mở');
      else if (open.name !== t.name.slice(3)) {
        report('L2', line, '{% ' + t.name + ' %} đóng nhầm {% ' + open.name + ' %} (dòng ' + open.line + ')');
      }
    }
  }
  for (const s of stack) report('L2', s.line, '{% ' + s.name + ' %} chưa đóng');
}

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.bwt')) yield p;
  }
}

const errors = [];
for (const dir of DIRS) {
  for (const file of walk(dir)) {
    const rel = file.split(path.sep).join('/');
    const report = (code, line, msg) => errors.push(rel + ':' + line + '  ' + code + '  ' + msg);
    lintFile(fs.readFileSync(file, 'utf8'), report);
  }
}

const warns = errors.filter((e) => /  W\d  /.test(e));
const fails = errors.filter((e) => !/  W\d  /.test(e));
if (warns.length) console.warn(warns.join('\n') + '\n(cảnh báo: ' + warns.length + ', không chặn build)');
if (fails.length) {
  console.error(fails.join('\n'));
  console.error('lint:dotliquid: ' + fails.length + ' lỗi tương thích Sapo DotLiquid');
  process.exit(1);
}
console.log('lint:dotliquid: PASS — không có lỗi chặn DotLiquid');
