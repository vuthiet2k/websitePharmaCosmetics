// Worktree là data plane (ADR-0006): mỗi task `.agent/worktrees/<taskId>` trên nhánh `agent/<taskId>`,
// tạo từ đỉnh nhánh tích hợp. Nhánh tích hợp có worktree riêng `_integration` cho merge queue.
// harness-allow G11 — git CLI option arrays and worktree descriptors are protocol constants.
import fs from 'node:fs';
import path from 'node:path';
import { git, headCommit, changedFiles } from '../verify/git.mjs';
import { filterDeliverableChanges } from './preflight.mjs';
import { HarnessError } from '../util/cli.mjs';
import { linkNodeModules, unlinkNodeModules } from './worktree-files.mjs';
import { hideTrackedState } from './tracked-state.mjs';
import {
  INTEGRATION_DIR,
  worktreeRoot,
  branchExists,
  isValidWorktree,
  resetBrokenWorktree,
  addWorktree,
  ensureIntegration,
} from './integration-worktree.mjs';

export { linkNodeModules, unlinkNodeModules, syncAttachments } from './worktree-files.mjs';
export { hideTrackedState, unhideTrackedState } from './tracked-state.mjs';
export { INTEGRATION_DIR, worktreeRoot, ensureIntegration } from './integration-worktree.mjs';
export { loadActive, saveActive } from './active-registry.mjs';

export function taskBranch(taskId, suffix = '') {
  return `agent/${taskId}${suffix ? `--${suffix}` : ''}`;
}

function restoreWorktreeBase(dir, integrationBranch, fallback) {
  try {
    const runFile = path.join(dir, '.agent', 'state', 'run-state.json');
    const run = fs.existsSync(runFile) ? JSON.parse(fs.readFileSync(runFile, 'utf8')) : null;
    if (run?.baseCommit) {
      const ok = git(dir, ['rev-parse', '--verify', '--quiet', `${run.baseCommit}^{commit}`], { allowFail: true });
      if (ok.code === 0) return run.baseCommit;
    }
  } catch {
    /* ignore corrupt run-state */
  }
  const mb = git(dir, ['merge-base', 'HEAD', integrationBranch], { allowFail: true });
  if (mb.code === 0 && mb.stdout.trim()) return mb.stdout.trim();
  return fallback ?? headCommit(dir);
}

/**
 * Worktree cũ không còn giá trị: chưa có tệp giao nộp nào đổi, không có commit riêng, và đỉnh tích hợp đã đi tiếp.
 * Dùng lại nó thì Builder dựng trên mã cũ (pharma: 4 worktree kẹt ở 6d2799a) → dựng lại từ đỉnh mới.
 */
function isOutdatedEmpty(dir, config, integrationHead, base) {
  const head = headCommit(dir);
  if (base || !integrationHead || !head || head === integrationHead) return false;
  const behind = git(dir, ['merge-base', '--is-ancestor', head, integrationHead], { allowFail: true }).code === 0;
  return behind && !filterDeliverableChanges(changedFiles(dir, head), config).length;
}

/**
 * Worktree cho task (hoặc ứng viên Arena). Có sẵn → dùng lại (attempt sau tiếp tục trên cùng thay đổi).
 * `stateHidden`: state theo dõi đã được đánh skip-worktree — startTask không cần lặp lại `update-index`.
 * @returns {{dir:string, branch:string, base:string, reused:boolean, stateHidden:boolean}}
 */
export function createTaskWorktree(root, config, taskId, { suffix = '', base } = {}) {
  const integration = ensureIntegration(root, config);
  const name = suffix ? `${taskId}--${suffix}` : taskId;
  const dir = path.join(worktreeRoot(root, config), name);
  const branch = taskBranch(taskId, suffix);
  if (isValidWorktree(dir) && isOutdatedEmpty(dir, config, integration.head, base)) removeWorktree(root, dir);
  if (isValidWorktree(dir)) {
    linkNodeModules(root, dir);
    hideTrackedState(dir);
    const restored = restoreWorktreeBase(dir, integration.branch, base ?? integration.head);
    return { dir, branch, base: restored, reused: true, stateHidden: true };
  }
  const stale = fs.existsSync(dir); // có thư mục hỏng bị xoá ⇒ prune của ensureIntegration chưa đủ
  resetBrokenWorktree(dir);
  const from = base ?? integration.head;
  if (!from) throw new HarnessError('INTEGRATION_EMPTY', 'Nhánh tích hợp chưa có commit');
  if (stale || !integration.pruned) git(root, ['worktree', 'prune']);
  addWorktree(root, config, ['-B', branch, dir, from]);
  git(dir, ['config', 'core.autocrlf', 'false'], { allowFail: true });
  linkNodeModules(root, dir);
  hideTrackedState(dir);
  return { dir, branch, base: from, reused: false, stateHidden: true };
}

export function attachExistingBranch(root, config, taskId, branch = taskBranch(taskId)) {
  if (!branchExists(root, branch)) return null;
  const integration = ensureIntegration(root, config);
  const name = branch.startsWith('agent/') ? branch.slice(6) : taskId;
  const dir = path.join(worktreeRoot(root, config), name);
  if (!isValidWorktree(dir)) {
    git(root, ['worktree', 'prune'], { allowFail: true });
    resetBrokenWorktree(dir);
    addWorktree(root, config, [dir, branch]);
    git(dir, ['config', 'core.autocrlf', 'false'], { allowFail: true });
  }
  linkNodeModules(root, dir);
  hideTrackedState(dir);
  const base = restoreWorktreeBase(dir, integration.branch, integration.head);
  return { dir, branch, base, reused: true, stateHidden: true };
}

/** Tuỳ chọn startTask lấy từ worktree vừa chuẩn bị: thư mục, base và cờ state đã ẩn. */
export function worktreeStartOpts(wt) {
  return { workRoot: wt.dir, baseCommit: wt.base, stateHidden: wt.stateHidden };
}

export function removeWorktree(root, dir, { branch, deleteBranch = false } = {}) {
  unlinkNodeModules(dir);
  if (fs.existsSync(dir)) git(root, ['worktree', 'remove', '--force', dir], { allowFail: true });
  fs.rmSync(dir, { recursive: true, force: true });
  git(root, ['worktree', 'prune'], { allowFail: true });
  if (branch && deleteBranch) git(root, ['branch', '-D', branch], { allowFail: true });
}

export function listTaskWorktrees(root, config) {
  const dir = worktreeRoot(root, config);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== INTEGRATION_DIR)
    .map((e) => ({ name: e.name, dir: path.join(dir, e.name) }));
}
