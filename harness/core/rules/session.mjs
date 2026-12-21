// Phiên làm việc: task đang chạy, discovery.ok, reads.log (G09, ADR-0008).
import path from 'node:path';
import { readJson, readText, exists, toPosix, walkFiles } from '../util/fsx.mjs';
import { matchGlob } from '../util/glob.mjs';
import { projectPaths } from '../paths.mjs';
import { loadFeatureList } from '../state.mjs';

export function sessionFiles(root) {
  const s = projectPaths(root).session;
  return {
    dir: s,
    discovery: path.join(s, 'discovery.ok'),
    reads: path.join(s, 'reads.log'),
    brief: path.join(s, 'brief.md'),
    stopBlocks: path.join(s, 'stop-blocks.json'),
    baseline: path.join(s, 'baseline.json'),
    verdict: path.join(s, 'verdict.json'),
  };
}

// Task đang chạy = run-state.json trỏ tới task ở BUILDING. Không có → chế độ tương tác.
export function currentTask(root) {
  const p = projectPaths(root);
  const run = readJson(p.runState, null);
  if (!run?.taskId) return null;
  // Worktree (data plane, ADR-0006): task là ảnh chụp do harness ghi vào run-state.
  if (run.task?.id === run.taskId)
    return { ...run.task, status: 'BUILDING', attempt: run.attempt ?? run.task.attempts };
  const task = loadFeatureList(root).tasks.find((t) => t.id === run.taskId);
  if (!task || task.status !== 'BUILDING') return null;
  return { ...task, attempt: run.attempt ?? task.attempts };
}

export function readLog(root) {
  const f = sessionFiles(root).reads;
  if (!exists(f)) return new Set();
  return new Set(
    readText(f)
      .split('\n')
      .map((l) => toPosix(l.trim()))
      .filter(Boolean),
  );
}

export function checkG09(root, task) {
  if (!task) return [];
  const files = sessionFiles(root);
  const disc = readJson(files.discovery, null);
  if (!disc || disc.taskId !== task.id || (disc.attempt ?? task.attempt) !== task.attempt) {
    return [
      { code: 'G09', message: `Chưa discover cho ${task.id}: chạy "haness discover --task ${task.id}" trước khi sửa` },
    ];
  }
  const reads = readLog(root);
  const unread = (task.uses ?? []).flatMap((u) => unreadUses(root, toPosix(u), reads));
  if (unread.length) return [{ code: 'G09', message: `Chưa đọc tài sản bắt buộc trong uses: ${unread.join(', ')}` }];
  return [];
}

// A glob entry is satisfied once every project file it matches has been read; a glob matching nothing stays unread.
function unreadUses(root, use, reads) {
  if (!/[*?[{]/.test(use)) return reads.has(use) ? [] : [use];
  const prefix = use.slice(0, use.search(/[*?[{]/)).replace(/[^/]*$/, '');
  if (!exists(path.join(root, prefix))) return [use];
  const matched = walkFiles(path.join(root, prefix), { root }).filter((file) => matchGlob(file, use));
  if (!matched.length) return [use];
  const missing = matched.filter((file) => !reads.has(file));
  return missing.length > 5 ? [...missing.slice(0, 5), `… (+${missing.length - 5} file của ${use})`] : missing;
}
