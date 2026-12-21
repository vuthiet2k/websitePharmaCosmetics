// Worktree là data plane (ADR-0006): mỗi task `.agent/worktrees/<taskId>` trên nhánh `agent/<taskId>`,
// tạo từ đỉnh nhánh tích hợp. Nhánh tích hợp có worktree riêng `_integration` cho merge queue.
// harness-allow G11 — git CLI option arrays and worktree descriptors are protocol constants.
import fs from 'node:fs';
import path from 'node:path';
import { git, headCommit } from '../verify/git.mjs';
import { HarnessError } from '../util/cli.mjs';
import { withLock } from '../util/mutex.mjs';

export const INTEGRATION_DIR = '_integration';

export function worktreeRoot(root, config) {
  return path.join(root, config.orchestrator?.worktreeDir ?? '.agent/worktrees');
}

function ensureExcluded(root) {
  try {
    const exclude = path.join(root, '.git', 'info', 'exclude');
    if (!fs.existsSync(path.dirname(exclude))) return;
    const text = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const missing = ['node_modules', '.agent/state/'].filter(
      (entry) => !lines.includes(entry) && !lines.includes(entry.replace(/\/$/, '')) && !lines.includes(`${entry}/`),
    );
    if (missing.length) {
      const prefix = text && !text.endsWith('\n') ? '\n' : '';
      fs.appendFileSync(exclude, `${prefix}${missing.join('\n')}\n`);
    }
  } catch {
    /* không ảnh hưởng nếu không phải git chuẩn */
  }
}

// Gắn junction/symlink node_modules vào worktree để lệnh test/vitest chạy cục bộ, tránh lỗi test:ENV.
export function linkNodeModules(root, dir) {
  ensureExcluded(root);
  const src = path.join(root, 'node_modules');
  const dst = path.join(dir, 'node_modules');
  if (!fs.existsSync(src) || fs.existsSync(dst)) return false;
  try {
    fs.symlinkSync(src, dst, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch {
    return false;
  }
}

export function syncAttachments(root, dir, task) {
  if (!root || !dir || root === dir) return false;
  const list = (task?.attachments ?? [])
    .map((item) => (typeof item === 'string' ? item : item?.path))
    .filter((rel) => typeof rel === 'string' && !path.isAbsolute(rel) && !rel.split(/[\\/]/).includes('..'));
  let copied = false;
  for (const rel of list) {
    const src = path.join(root, rel);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied = true;
  }
  return copied;
}

export function unlinkNodeModules(dir) {
  const dst = path.join(dir, 'node_modules');
  try {
    if (!fs.lstatSync(dst).isSymbolicLink()) return;
    if (process.platform === 'win32') {
      try {
        fs.rmdirSync(dst);
      } catch {
        fs.rmSync(dst, { force: true });
      }
      return;
    }
    fs.unlinkSync(dst);
  } catch {
    /* không phải symlink hoặc đã xoá */
  }
}

const branchExists = (root, branch) =>
  git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).code === 0;

const isValidWorktree = (dir) =>
  fs.existsSync(path.join(dir, '.git')) &&
  git(dir, ['rev-parse', '--is-inside-work-tree'], { allowFail: true }).code === 0;

function resetBrokenWorktree(dir) {
  if (!fs.existsSync(dir)) return;
  unlinkNodeModules(dir);
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Nhánh tích hợp (tạo từ HEAD nếu chưa có) + worktree của nó. */
export function ensureIntegration(root, config) {
  const branch = config.orchestrator?.integrationBranch ?? 'harness/integration';
  const dir = path.join(worktreeRoot(root, config), INTEGRATION_DIR);
  if (!branchExists(root, branch)) git(root, ['branch', branch, 'HEAD']);
  if (!isValidWorktree(dir)) {
    resetBrokenWorktree(dir);
    git(root, ['worktree', 'prune']);
    git(root, ['worktree', 'add', '--force', dir, branch]);
  }
  linkNodeModules(root, dir);
  syncIntegration(root, dir);
  return { branch, dir, head: headCommit(dir) };
}

function syncIntegration(root, dir) {
  const dirty = git(dir, ['status', '--porcelain']).stdout.trim();
  if (dirty) {
    throw new HarnessError('INTEGRATION_DIRTY', 'Worktree tích hợp có thay đổi chưa lưu');
  }
  const integrationHead = headCommit(dir);
  const rootHead = headCommit(root);
  const ancestor = git(dir, ['merge-base', '--is-ancestor', integrationHead, rootHead], { allowFail: true });
  if (ancestor.code === 0 && integrationHead !== rootHead) {
    git(dir, ['merge', '--ff-only', rootHead]);
  }
}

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

export function hideTrackedState(dir) {
  const r = git(dir, ['ls-files', '--', '.agent/state', '.agent/feature_list.json'], { allowFail: true });
  const files = r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (files.length) git(dir, ['update-index', '--skip-worktree', ...files], { allowFail: true });
}

export function unhideTrackedState(dir) {
  const r = git(dir, ['ls-files', '--', '.agent/state', '.agent/feature_list.json'], { allowFail: true });
  const files = r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (files.length) git(dir, ['update-index', '--no-skip-worktree', ...files], { allowFail: true });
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
  if (isValidWorktree(dir)) {
    linkNodeModules(root, dir);
    hideTrackedState(dir);
    return { dir, branch, base: restoreWorktreeBase(dir, integration.branch, base ?? integration.head), reused: true };
  }
  resetBrokenWorktree(dir);
  const from = base ?? integration.head;
  if (!from) throw new HarnessError('INTEGRATION_EMPTY', 'Nhánh tích hợp chưa có commit');
  git(root, ['worktree', 'prune']);
  git(root, ['worktree', 'add', '--force', '-B', branch, dir, from]);
  git(dir, ['config', 'core.autocrlf', 'false'], { allowFail: true });
  linkNodeModules(root, dir);
  hideTrackedState(dir);
  return { dir, branch, base: from, reused: false };
}

export function attachExistingBranch(root, config, taskId, branch = taskBranch(taskId)) {
  if (!branchExists(root, branch)) return null;
  const integration = ensureIntegration(root, config);
  const name = branch.startsWith('agent/') ? branch.slice(6) : taskId;
  const dir = path.join(worktreeRoot(root, config), name);
  if (!isValidWorktree(dir)) {
    git(root, ['worktree', 'prune'], { allowFail: true });
    resetBrokenWorktree(dir);
    git(root, ['worktree', 'add', '--force', dir, branch]);
    git(dir, ['config', 'core.autocrlf', 'false'], { allowFail: true });
  }
  linkNodeModules(root, dir);
  hideTrackedState(dir);
  const base = restoreWorktreeBase(dir, integration.branch, integration.head);
  return { dir, branch, base, reused: true };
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
  const file = activeFile(root);
  return withLock(`${file}.lock`, () => {
    let all = {};
    try {
      all = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      all = {};
    }
    if (info) all[taskId] = { ...info, dir: path.relative(root, info.dir).split(path.sep).join('/') };
    else delete all[taskId];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
  });
}
