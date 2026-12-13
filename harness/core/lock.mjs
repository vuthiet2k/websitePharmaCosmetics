// harness.lock.json + vùng marker (docs/09 §1–§2, ADR-0005): đọc/ghi lock, phát hiện sửa tay.
import path from 'node:path';
import { readJson, writeJson, hashFile, sha256, exists, readText, nowIso } from './util/fsx.mjs';
import { projectPaths } from './paths.mjs';

const BEGIN_RE = /(<!--|#)\s*harness:begin id=([\w-]+) spec=([^\s>]+)\s*(-->)?/g;

export function sectionMarkers(text = '') {
  return [...text.matchAll(BEGIN_RE)].map((m) => ({ id: m[2], spec: m[3] }));
}

function regionRe(id) {
  return new RegExp(
    `((?:<!--|#)\\s*harness:begin id=${id} spec=[^\\s>]+\\s*(?:-->)?)[\\s\\S]*?` +
      `((?:<!--|#)\\s*harness:end id=${id}\\s*(?:-->)?)`,
  );
}

export function extractSection(text, id) {
  const m = regionRe(id).exec(text);
  return m ? m[0] : null;
}

/**
 * Thay nội dung vùng marker trong file hiện có bằng vùng tương ứng của bản render mới.
 * @returns {{text:string|null, missing:string[]}} missing = id không tìm thấy marker trong file hiện có.
 */
export function replaceSections(existing, rendered, ids) {
  let text = existing;
  const missing = [];
  for (const id of ids) {
    const fresh = extractSection(rendered, id);
    if (!fresh) throw new Error(`Template thiếu vùng ${id}`);
    if (!regionRe(id).test(text)) {
      missing.push(id);
      continue;
    }
    text = text.replace(regionRe(id), () => fresh);
  }
  return { text: missing.length ? null : text, missing };
}

export function sectionHashes(text, ids) {
  return Object.fromEntries(ids.map((id) => [id, sha256(extractSection(text, id) ?? '')]));
}

export function readLock(root) {
  return readJson(projectPaths(root).lock, null);
}

export function writeLock(root, lock) {
  const data = { schemaVersion: 1, ...lock, renderedAt: nowIso() };
  data.files = Object.fromEntries(Object.entries(data.files ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  writeJson(projectPaths(root).lock, data);
  return data;
}

/**
 * So file hiện tại với lock: managed/generated lệch hash → modified; sections lệch hash vùng → modified.
 * @returns {Array<{file:string, mode:string, issue:string}>}
 */
export function diffLock(root, lock = readLock(root)) {
  const out = [];
  if (!lock) return [{ file: '.agent/harness.lock.json', mode: 'generated', issue: 'missing' }];
  for (const [file, entry] of Object.entries(lock.files ?? {})) {
    const abs = path.join(root, file);
    if (entry.mode === 'seed') continue;
    if (!exists(abs)) {
      out.push({ file, mode: entry.mode, issue: 'missing' });
      continue;
    }
    if ((entry.mode === 'managed' || entry.mode === 'generated') && entry.hash && hashFile(abs) !== entry.hash) {
      out.push({ file, mode: entry.mode, issue: 'modified' });
    }
    if (entry.mode === 'sections') {
      const now = sectionHashes(readText(abs), Object.keys(entry.sections ?? {}));
      for (const [id, h] of Object.entries(entry.sections ?? {})) {
        if (now[id] !== h) out.push({ file: `${file}#${id}`, mode: 'sections', issue: 'modified' });
      }
    }
  }
  return out;
}
