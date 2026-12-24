// Early No-Op & Preflight Scope Guards: filter harness-owned paths and reject non-editable task scopes before Builder.
import { isHarnessOwned } from '../verify/context.mjs';
import { HARD_LOCKED } from '../discipline.mjs';
import { matchAny } from '../util/glob.mjs';
import { toPosix } from '../util/fsx.mjs';

const DEFAULT_STATE_FILES = ['.agent/feature_list.json', '.agent/progress.txt', '.agent/decisions.md'];

export function isNonDeliverablePath(relPath, config = {}) {
  const norm = toPosix(String(relPath ?? '').trim()).replace(/^\.\//, '');
  if (!norm) return true;
  if (norm.startsWith('.agent/state/') || norm === '.agent/state') return true;
  if (isHarnessOwned(norm)) return true;
  const stateFiles = config?.orchestrator?.stateFiles ?? DEFAULT_STATE_FILES;
  if (matchAny(norm, stateFiles)) return true;
  const notes = config?.exemptions?.agentNotes ?? [];
  return notes.length > 0 && matchAny(norm, notes);
}

export function filterDeliverableChanges(items = [], config = {}) {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => {
    const rel = typeof item === 'string' ? item : item?.path;
    return !isNonDeliverablePath(rel, config);
  });
}

/**
 * verify-full cũ còn dùng được cho đúng bộ tệp giao nộp hiện tại? Bộ rỗng (không đổi code) không bao giờ đạt,
 * trừ task chỉ báo cáo — tránh duyệt/commit một lượt không làm gì (F-001 pharma 17/12).
 */
export function sameDeliverables(task, verified = [], current = [], config = {}) {
  if (!current.length && task?.allow_report_only !== true) return false;
  const norm = (xs) => [...new Set(filterDeliverableChanges(xs, config))].sort().join('\0');
  return norm(verified) === norm(current);
}

export function checkEditableScope(task, config = {}) {
  if (!task || task.allow_report_only === true) return { ok: true };
  const allowed = Array.isArray(task.files_allowed)
    ? task.files_allowed.map((p) => toPosix(String(p ?? '').trim())).filter(Boolean)
    : [];
  if (!allowed.length) {
    return {
      ok: false,
      code: 'PREFLIGHT_EMPTY_SCOPE',
      reason: 'PREFLIGHT_EMPTY_SCOPE: Công việc chưa có tệp hợp lệ trong files_allowed để AI chỉnh sửa.',
    };
  }
  const locked = [...HARD_LOCKED, ...(config?.protectedPaths ?? [])];
  const editable = allowed.filter((p) => !isNonDeliverablePath(p, config) && !matchAny(p, locked));
  if (!editable.length) {
    return {
      ok: false,
      code: 'PREFLIGHT_EMPTY_SCOPE',
      reason: 'PREFLIGHT_EMPTY_SCOPE: Mọi đường dẫn trong files_allowed đều thuộc vùng bảo vệ hoặc metadata harness.',
    };
  }
  return { ok: true, editable };
}
