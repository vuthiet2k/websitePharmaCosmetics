// Luật theo đường dẫn: G01, G02, G07, G08, G13 (docs/05 §1.1, ADR-0007).
import path from 'node:path';
import { matchAny } from '../util/glob.mjs';
import { isInside, toPosix } from '../util/fsx.mjs';

export const PRIVILEGED_ROLES = new Set(['harness', 'human']);

// G13: chuẩn hoá đường dẫn mục tiêu; trả null nếu ra ngoài PROJECT_ROOT.
export function resolveTarget(root, filePath) {
  if (!filePath) return null;
  const abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  if (!isInside(root, abs)) return { abs, rel: null, outside: true };
  return { abs, rel: toPosix(path.relative(root, abs)), outside: false };
}

export function checkG13(target, config) {
  if (config.rules?.blockOutsideRoot === false) return [];
  if (!target?.outside) return [];
  return [{ code: 'G13', message: `Ghi ra ngoài PROJECT_ROOT bị cấm: ${toPosix(target.abs)}` }];
}

export function checkG01G02(relPath, isNew, config) {
  if (!isNew) return [];
  const out = [];
  const ext = path.extname(relPath).toLowerCase();
  if ((config.fileTypes?.denyCreate ?? []).includes(ext)) {
    out.push({ code: 'G01', message: `Đuôi "${ext}" bị cấm tạo cho stack này (fileTypes.denyCreate)` });
  }
  const hit = (config.fileTypes?.denyCreatePatterns ?? []).find((g) => matchAny(relPath, [g]));
  if (hit) out.push({ code: 'G02', message: `Tên file rác khớp "${hit}" — đặt tên theo domain` });
  return out;
}

export function checkG07(relPath, role, config) {
  if (PRIVILEGED_ROLES.has(role)) return [];
  if (role === 'spec-test' && matchAny(relPath, ['tests/protected/**'])) return [];
  const hit = (config.protectedPaths ?? []).find((g) => matchAny(relPath, [g]));
  return hit ? [{ code: 'G07', message: `"${relPath}" thuộc vùng bảo vệ "${hit}" — vai ${role} không được sửa` }] : [];
}

export function isAgentNote(relPath, config) {
  return matchAny(relPath, config.exemptions?.agentNotes ?? []);
}

export function checkG08(relPath, task, config) {
  if (!task) return [];
  if (isAgentNote(relPath, config)) return [];
  if (matchAny(relPath, task.files_allowed ?? [])) return [];
  return [{ code: 'G08', message: `"${relPath}" ngoài files_allowed của ${task.id}` }];
}
