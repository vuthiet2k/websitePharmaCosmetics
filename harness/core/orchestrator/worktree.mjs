// Worktree là data plane (ADR-0006): mỗi task `.agent/worktrees/<taskId>` trên nhánh `agent/<taskId>`,
// tạo từ đỉnh nhánh tích hợp. Nhánh tích hợp có worktree riêng `_integration` cho merge queue.
import fs from 'node:fs';
import path from 'node:path';
import { git, headCommit } from '../verify/git.mjs';
import { HarnessError } from '../util/cli.mjs';

export const INTEGRATION_DIR = '_integration';

export function worktreeRoot(root, config) {
  return path.join(root, config.orchestrator?.worktreeDir ?? '.agent/worktrees');
}

const branchExists = (root, branch) =>
  git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).code === 0;

/** Nhánh tích hợp (tạo từ HEAD nếu chưa có) + worktree của nó. */
export function ensureIntegration(root, config) {
  const branch = config.orchestrator?.integrationBranch ?? 'harness/integration';
  const dir = path.join(worktreeRoot(root, config), INTEGRATION_DIR);
  if (!branchExists(root, branch)) git(root, ['branch', branch, 'HEAD']);
  if (!fs.existsSync(path.join(dir, '.git'))) {
    git(root, ['worktree', 'prune']);
    git(root, ['worktree', 'add', '--force', dir, branch]);
  }
  return { branch, dir, head: headCommit(dir) };
}

export function taskBranch(taskId, suffix = '') {
  return `agent/${taskId}${suffix ? `--${suffix}` : ''}`;
}

/**
 * Worktree cho task (hoặc ứng viên Arena). Có sẵn → dùng lại (attempt sau tiếp tục trên cùng thay đổi).
 * @returns {{dir:string, branch:string, base:string, reused:boolean}}
 */
export function createTaskWorktree(root, config, taskId, { suffix = '', base } = {}) {
  const integration = ensureIntegration(root, config);
  const name = suffix ? `${taskId}--${suffix}` : taskId;
  const dir = path.join(worktreeRoot(root, config), name);
  const branch = taskBranch(taskId, suffix);
  if (fs.existsSync(path.join(dir, '.git'))) return { dir, branch, base: headCommit(dir), reused: true };
  const from = base ?? integration.head;
  if (!from) throw new HarnessError('INTEGRATION_EMPTY', 'Nhánh tích hợp chưa có commit');
  git(root, ['worktree', 'prune']);
  git(root, ['worktree', 'add', '--force', '-B', branch, dir, from]);
  git(dir, ['config', 'core.autocrlf', 'false'], { allowFail: true });
  return { dir, branch, base: from, reused: false };
}

export function removeWorktree(root, dir, { branch, deleteBranch = false } = {}) {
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

// Sổ worktree đang hoạt động của từng task (control plane): tiếp tục đúng worktree sau khi người duyệt/khởi động lại.
const activeFile = (root) => path.join(root, '.agent', 'state', 'worktrees.json');

export function loadActive(root, taskId) {
  try {
    const all = JSON.parse(fs.readFileSync(activeFile(root), 'utf8'));
    const info = all[taskId];
    if (!info) return null;
    const dir = path.join(root, info.dir);
    return fs.existsSync(path.join(dir, '.git')) ? { ...info, dir } : null;
  } catch {
    return null;
  }
}

export function saveActive(root, taskId, info) {
  let all = {};
  try {
    all = JSON.parse(fs.readFileSync(activeFile(root), 'utf8'));
  } catch {
    all = {};
  }
  if (info) all[taskId] = { ...info, dir: path.relative(root, info.dir).split(path.sep).join('/') };
  else delete all[taskId];
  fs.mkdirSync(path.dirname(activeFile(root)), { recursive: true });
  fs.writeFileSync(activeFile(root), `${JSON.stringify(all, null, 2)}\n`);
}
