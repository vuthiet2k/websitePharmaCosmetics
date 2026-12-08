// content-rules.mjs — luật nội dung G01–G12 dùng chung cho pre-edit-guard và verify (docs/05 §3).
import path from 'node:path';
import { minimatch } from 'minimatch';
import { lineLimitFor } from './config.mjs';

const JUNK_NAME = /^(utils\d+|chunk\d+|temp.*|helper|.*\.bak)$/i;
const ABS_PATH = /(^|[\s'"`(=])([A-Za-z]:[\\/]|\/mnt\/|\/home\/)/;
const OPEN = '([{';
const CLOSE = ')]}';

/** Ternary lồng: gặp `?` mới khi ternary cùng cấp ngoặc chưa kết thúc (`,` `;` hoặc đóng ngoặc). */
export function hasNestedTernary(line) {
  const code = line.replace(/\/\/.*$/, '').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
  const active = [false];
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    if (OPEN.includes(ch)) active.push(false);
    else if (CLOSE.includes(ch)) active.length > 1 && active.pop();
    else if (ch === ',' || ch === ';') active[active.length - 1] = false;
    else if (ch === '?' && code[i + 1] !== '.' && code[i + 1] !== '?' && code[i - 1] !== '?') {
      if (active[active.length - 1]) return true;
      active[active.length - 1] = true;
    }
  }
  return false;
}

export const matchAny = (rel, globs = []) => globs.some((g) => minimatch(rel, g, { dot: true }));

const isScanned = (config, rel) => (config.fileTypes.scan ?? []).includes(path.extname(rel).toLowerCase());

/** Luật theo đường dẫn: G01 protected, G02 tên rác, G07 denyCreate. */
export function checkPath(config, rel, { isNew = false, role = 'builder' } = {}) {
  const out = [];
  const guarded = ['tests/protected/**', 'harness/**', '.claude/**', 'harness.config.json', '.agent/feature_list.json'];
  if (role !== 'human' && matchAny(rel, [...guarded, ...(config.protectedPaths ?? [])])) {
    out.push({ rule: 'G01', msg: `${rel} là vùng bảo vệ` });
  }
  const base = path.basename(rel, path.extname(rel));
  if (isNew && JUNK_NAME.test(base)) out.push({ rule: 'G02', msg: `tên file rác: ${rel}` });
  const deny = config.fileTypes.denyCreatePatterns ?? [];
  if (isNew && matchAny(rel, [...(config.fileTypes.denyCreate ?? []), ...deny])) {
    out.push({ rule: 'G07', msg: `không được tạo ${rel}` });
  }
  return out;
}

/**
 * Luật nội dung. before=null nghĩa là file mới. Chỉ dòng thêm/đổi mới bị xét (G05/G06/G11),
 * G04 chỉ chặn khi file vượt giới hạn mà trước đó chưa vượt.
 */
export function checkContent(config, rel, after, before = null) {
  const out = [];
  const lines = after.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const oldSet = new Set((before ?? '').split(/\r?\n/));
  const fresh = lines.filter((l) => !oldSet.has(l));
  if (config.rules.forbidAbsolutePaths && fresh.some((l) => ABS_PATH.test(l))) {
    out.push({ rule: 'G12', msg: `${rel}: có đường dẫn tuyệt đối` });
  }
  if (!isScanned(config, rel)) return out;
  if (before === null && lines.length < config.limits.minFileLines
    && !matchAny(rel, config.limits.minFileLinesExempt)) {
    out.push({ rule: 'G03', msg: `${rel}: file mới ${lines.length} dòng < ${config.limits.minFileLines}` });
  }
  const limit = lineLimitFor(config, rel);
  const oldCount = before === null ? 0 : before.split(/\r?\n/).length;
  if (lines.length > limit && oldCount <= limit) {
    out.push({ rule: 'G04', msg: `${rel}: ${lines.length} > ${limit} dòng` });
  }
  const long = fresh.find((l) => l.length > config.limits.maxLineLength);
  if (long) out.push({ rule: 'G05', msg: `${rel}: dòng dài ${long.length} > ${config.limits.maxLineLength}` });
  if (config.rules.noNestedTernary && fresh.some(hasNestedTernary)) {
    out.push({ rule: 'G06', msg: `${rel}: ternary lồng nhau` });
  }
  const minified = before === null && lines.length > 0 && lines.some((l) => l.length > 400);
  if (minified) out.push({ rule: 'G10', msg: `${rel}: nghi one-liner né giới hạn` });
  for (const p of config.rules.bannedPatterns ?? []) {
    if (fresh.some((l) => new RegExp(p.regex ?? p).test(l))) {
      out.push({ rule: 'G11', msg: `${rel}: mẫu cấm ${p.why ?? p.regex ?? p}` });
    }
  }
  return out;
}

/** G08 ngoài files_allowed, G09 vượt budget — chỉ khi có task đang chạy. */
export function checkScope(config, rel, runState) {
  if (!runState?.taskId) return [];
  const allowed = runState.filesAllowed ?? [];
  if (allowed.length && !matchAny(rel, allowed)) {
    return [{ rule: 'G08', msg: `${rel} ngoài files_allowed của ${runState.taskId}` }];
  }
  const touched = new Set([...(runState.touched ?? []), rel]);
  if (touched.size > config.budget.maxChangedFiles) {
    return [{ rule: 'G09', msg: `vượt budget ${config.budget.maxChangedFiles} file` }];
  }
  return [];
}
