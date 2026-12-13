// Luật nội dung theo dòng: G03, G04, G05, G10, G12 (docs/05 §1.1, ADR-0007).
import path from 'node:path';
import { matchAny } from '../util/glob.mjs';
import { lineCount } from '../util/fsx.mjs';
import { isAgentNote } from './path-rules.mjs';

// Ghép từ mảnh để chính file luật không tự khớp G12.
const DRIVE = '(?<![\\p{L}\\p{N}_])[A-Za-z]:' + '(?:\\\\{1,2}|/)(?=[^\\s])';
const POSIX = '(?:^|[\\s"\'(=,\\[])/' + '(?:mnt|home|Users|media|Volumes)/';
export const ABSOLUTE_PATH_RE = new RegExp(`${DRIVE}|${POSIX}`, 'u');

const splitLines = (t) => (t ?? '').replace(/\r\n/g, '\n').split('\n');

export function pragmaAllows(line, code, config) {
  const pragma = config.exemptions?.pragma ?? 'harness-allow';
  if (!['G05', 'G11', 'G12'].includes(code)) return false;
  return new RegExp(`${pragma}\\s+[A-Z0-9, ]*\\b${code}\\b`).test(line);
}

// Dòng mới = dòng có trong after nhiều hơn số lần có trong before (multiset).
export function addedLines(before, after) {
  const pool = new Map();
  for (const l of splitLines(before)) pool.set(l, (pool.get(l) ?? 0) + 1);
  const out = [];
  splitLines(after).forEach((l, i) => {
    const n = pool.get(l) ?? 0;
    if (n > 0) pool.set(l, n - 1);
    else out.push({ text: l, line: i + 1 });
  });
  return out;
}

export function isSourceFile(relPath, config) {
  return (config.fileTypes?.sourceExt ?? []).includes(path.extname(relPath).toLowerCase());
}

export function isTestFile(relPath, config) {
  return matchAny(relPath, config.exemptions?.testFiles ?? []);
}

function meaningfulLines(text) {
  return splitLines(text).filter((l) => {
    const t = l.trim();
    return t && !/^(\/\/|\/\*|\*|\*\/|#|<!--)/.test(t) && !/^[{}()[\];,]+$/.test(t);
  }).length;
}

export function checkG03(relPath, after, isNew, config) {
  if (!isNew || !isSourceFile(relPath, config) || isTestFile(relPath, config)) return [];
  if (matchAny(relPath, config.limits?.minFileLinesExempt ?? [])) return [];
  const min = config.limits?.minFileLines ?? 0;
  const n = meaningfulLines(after);
  return n < min
    ? [{ code: 'G03', message: `File mới chỉ ${n} dòng có nghĩa (< ${min}) — gộp vào module có sẵn` }]
    : [];
}

export function lineLimitFor(relPath, config) {
  const limits = config.limits?.lineLimits ?? {};
  return limits[path.extname(relPath).toLowerCase()] ?? limits.default ?? Infinity;
}

export function checkG04(relPath, before, after, config) {
  if (isAgentNote(relPath, config) || !isSourceFile(relPath, config)) return [];
  const limit = lineLimitFor(relPath, config);
  const [b, a] = [lineCount(before ?? ''), lineCount(after)];
  return a > limit && a > b
    ? [{ code: 'G04', message: `${a} dòng > giới hạn ${limit} và đang lớn thêm — tách theo trách nhiệm` }]
    : [];
}

export function checkG05(relPath, added, config) {
  if (isAgentNote(relPath, config) || !isSourceFile(relPath, config)) return [];
  const max = config.limits?.maxLineLength ?? Infinity;
  return added
    .filter((l) => [...l.text].length > max && !pragmaAllows(l.text, 'G05', config))
    .map((l) => ({ code: 'G05', line: l.line, message: `Dòng ${l.line} dài ${[...l.text].length} > ${max} ký tự` }));
}

export function checkG10(relPath, added, config) {
  const out = [];
  for (const rule of config.rules?.bannedPatterns ?? []) {
    if (!matchAny(relPath, rule.appliesTo ?? ['**'])) continue;
    let re;
    try {
      re = new RegExp(rule.regex);
    } catch {
      continue;
    }
    const hit = added.find((l) => re.test(l.text));
    if (hit) out.push({ code: 'G10', line: hit.line, message: `${rule.message} (dòng ${hit.line})` });
  }
  return out;
}

export function checkG12(relPath, added, config) {
  if (config.rules?.forbidAbsolutePaths === false) return [];
  if (matchAny(relPath, config.exemptions?.absolutePathAllow ?? [])) return [];
  return added
    .filter((l) => ABSOLUTE_PATH_RE.test(l.text) && !pragmaAllows(l.text, 'G12', config))
    .map((l) => ({
      code: 'G12',
      line: l.line,
      message: `Đường dẫn tuyệt đối ở dòng ${l.line} — dùng đường dẫn tương đối/định vị lúc chạy`,
    }));
}
