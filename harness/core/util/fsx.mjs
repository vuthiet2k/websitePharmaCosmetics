// Tiện ích hệ tệp dùng chung. Mọi đường dẫn lưu ra đĩa là tương đối, dùng '/'.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const toPosix = (p) => p.split('\\').join('/');

export function relPosix(root, abs) {
  return toPosix(path.relative(root, abs));
}

export function isInside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function exists(p) {
  return fs.existsSync(p);
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readText(p, fallback = null) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT' && fallback !== null) return fallback;
    throw err;
  }
}

export function readJson(p, fallback) {
  if (!fs.existsSync(p)) {
    if (fallback !== undefined) return fallback;
    const err = new Error(`Không tìm thấy ${p}`);
    err.code = 'ENOENT';
    throw err;
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

// Ghi nguyên tử: ghi file tạm cùng thư mục rồi rename (an toàn khi crash giữa chừng).
export function writeText(p, text) {
  ensureDir(path.dirname(p));
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, p);
}

export function writeJson(p, data) {
  writeText(p, `${JSON.stringify(data, null, 2)}\n`);
}

export function appendLine(p, line) {
  ensureDir(path.dirname(p));
  fs.appendFileSync(p, `${line}\n`);
}

export function sha256(text) {
  return `sha256:${crypto.createHash('sha256').update(text).digest('hex')}`;
}

// Hash không phụ thuộc CRLF/LF để tamper-check ổn định giữa Windows và POSIX.
export function hashFile(p) {
  if (!fs.existsSync(p)) return null;
  const buf = fs.readFileSync(p);
  const text = buf.includes(0) ? buf : buf.toString('utf8').replace(/\r\n/g, '\n');
  return sha256(text);
}

export function walkFiles(dir, { skipDirs = ['.git', 'node_modules'], root = dir } = {}) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.includes(entry.name)) out.push(...walkFiles(full, { skipDirs, root }));
    } else if (entry.isFile()) out.push(relPosix(root, full));
  }
  return out;
}

export function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function newRunId(prefix = 'R') {
  const stamp = nowIso().replace(/[-:T]/g, '').slice(0, 14);
  return `${prefix}-${stamp}-${crypto.randomBytes(3).toString('hex')}`;
}

export function randomHex(bytes = 3) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function lineCount(text) {
  if (!text) return 0;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}
