// task adopt (chỉ HARNESS_ROLE=human): ghi nhận việc của task đã nằm trong commit có sẵn trên HEAD
// (làm tay ngoài orchestrator), đưa task qua máy trạng thái hợp lệ tới DONE thay vì để Builder chạy lại vô ích.
import { HarnessError, EXIT } from './util/cli.mjs';
import { readText, nowIso } from './util/fsx.mjs';
import { matchAny } from './util/glob.mjs';
import { projectPaths } from './paths.mjs';
import { loadConfig } from './config.mjs';
import { getTask, transition, canTransition } from './state.mjs';
import { parseProgress } from './progress-format.mjs';
import { git } from './verify/git.mjs';
import { syncState } from './orchestrator/merge-queue.mjs';
import { loadActive, saveActive, removeWorktree, taskBranch } from './orchestrator/worktree.mjs';

const FINAL = ['DONE', 'CANCELLED'];
// Thứ tự ưu tiên bước kế tiếp trên đường tới DONE; mọi bước vẫn qua canTransition/guard của state.mjs.
const STEPS = ['DONE', 'RECONCILING', 'PLANNED', 'COMMITTABLE'];
const MAX_STEPS = 5;

function resolveCommit(root, ref) {
  const r = git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allowFail: true });
  const full = r.code === 0 ? r.stdout.trim() : '';
  if (!/^[0-9a-f]{40,64}$/.test(full)) throw new HarnessError('COMMIT_UNKNOWN', `Không tìm thấy commit "${ref}"`);
  const anc = git(root, ['merge-base', '--is-ancestor', full, 'HEAD'], { allowFail: true });
  if (anc.code !== 0) {
    throw new HarnessError('COMMIT_NOT_ON_HEAD', `Commit ${full.slice(0, 12)} không phải tổ tiên của HEAD`);
  }
  return full;
}

// Mỗi phần tử: sha đơn hoặc dải "a..b" (bung bằng rev-list, cũ → mới); cho phép nhiều giá trị cách nhau dấu phẩy.
export function expandCommits(root, refs) {
  const list = (Array.isArray(refs) ? refs : [refs]).flatMap((r) => String(r ?? '').split(','));
  const out = [];
  for (const raw of list.map((r) => r.trim()).filter(Boolean)) {
    if (!raw.includes('..')) {
      out.push(resolveCommit(root, raw));
      continue;
    }
    const [from, to] = raw.split('..');
    const range = `${resolveCommit(root, from)}..${resolveCommit(root, to)}`;
    const revs = git(root, ['rev-list', '--reverse', range], { allowFail: true }).stdout.trim();
    if (!revs) throw new HarnessError('COMMIT_RANGE_EMPTY', `Dải commit "${raw}" không có commit nào`);
    out.push(...revs.split('\n').map((h) => h.trim()));
  }
  if (!out.length) throw new HarnessError('USAGE', 'Cần ít nhất một --commit <sha>');
  return [...new Set(out)];
}

export function commitFiles(root, commits) {
  const files = new Set();
  for (const sha of commits) {
    const r = git(root, ['show', '--format=', '--name-only', '--diff-merges=first-parent', sha], { allowFail: true });
    for (const f of r.stdout.split('\n').map((l) => l.trim())) if (f) files.add(f);
  }
  return [...files].sort();
}

function assertTouchesScope(task, commits, files) {
  const allowed = task.files_allowed ?? [];
  if (files.some((f) => matchAny(f, allowed))) return;
  const short = commits.map((c) => c.slice(0, 8)).join(', ');
  const touched = files.length ? files.join(', ') : '(không có file nào)';
  throw new HarnessError(
    'COMMIT_OUT_OF_SCOPE',
    `Commit ${short} không sửa file nào trong files_allowed của ${task.id}. File commit đã đụng: ${touched}`,
    { details: { files, files_allowed: allowed } },
  );
}

function cleanupWorktree(root, taskId) {
  const active = loadActive(root, taskId);
  if (active) removeWorktree(root, active.dir, { branch: active.branch, deleteBranch: true });
  else git(root, ['branch', '-D', taskBranch(taskId)], { allowFail: true });
  saveActive(root, taskId, null);
  return Boolean(active);
}

function syncDoneProgress(root, config, taskId, commit, note) {
  const { entries } = parseProgress(readText(projectPaths(root).progress, ''));
  if (entries.some((e) => e.task === taskId && e.status === 'DONE')) return { committed: false, skipped: true };
  const stateFiles = config?.orchestrator?.stateFiles ?? ['.agent/feature_list.json', '.agent/progress.txt'];
  const summary = `người ghi nhận đã xong ở commit ${commit.slice(0, 8)}${note ? ` — ${note}` : ''}`;
  const done = { task: taskId, status: 'DONE', at: nowIso(), summary, files: [], next: '(không)' };
  return syncState(root, taskId, [], { stateFiles, extra: [done], config });
}

/**
 * Ghi nhận task đã xong ở commit có sẵn. Chỉ người (HARNESS_ROLE=human), commit phải là tổ tiên của HEAD
 * và đụng ít nhất một file trong files_allowed.
 * @returns {{task:object, commits:string[], files:string[], path:string[], worktreeRemoved:boolean}}
 */
export function adoptTask(root, taskId, options = {}) {
  const { env = process.env, note = null, config = loadConfig(root) } = options;
  if ((env.HARNESS_ROLE ?? '') !== 'human') {
    throw new HarnessError('ROLE_FORBIDDEN', 'task adopt chỉ chạy với HARNESS_ROLE=human', { exit: EXIT.HUMAN });
  }
  if (!taskId) throw new HarnessError('USAGE', 'task adopt <id> --commit <sha>');
  const task = getTask(root, taskId);
  if (FINAL.includes(task.status)) {
    throw new HarnessError('TASK_FINAL', `${taskId} đang ${task.status}, không thể ghi nhận lại`);
  }
  const commits = expandCommits(root, options.commits ?? options.commit);
  const files = commitFiles(root, commits);
  assertTouchesScope(task, commits, files);
  const commit = commits.at(-1);
  const evidence = { adopted: true, commit, commits, note: note ?? null };
  const path = [task.status];
  let current = task;
  for (let i = 0; i < MAX_STEPS && current.status !== 'DONE'; i += 1) {
    const to = STEPS.find((s) => canTransition(current.status, s));
    if (!to) throw new HarnessError('TRANSITION_INVALID', `${taskId}: không có đường từ ${current.status} tới DONE`);
    const patch = to === 'DONE' ? { commit } : undefined;
    current = transition(root, taskId, to, { config, actor: 'human', evidence, patch });
    path.push(to);
  }
  if (current.status !== 'DONE') throw new HarnessError('TRANSITION_INVALID', `${taskId}: dừng ở ${current.status}`);
  const worktreeRemoved = cleanupWorktree(root, taskId);
  const progress = syncDoneProgress(root, config, taskId, commit, note);
  return { task: current, commits, files, path, worktreeRemoved, progress };
}
