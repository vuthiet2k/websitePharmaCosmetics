// Nhánh tích hợp và worktree `_integration` của nó (ADR-0006) + thao tác worktree git dùng chung.
// harness-allow G11 — git CLI option arrays and worktree descriptors are protocol constants.
import fs from 'node:fs';
import path from 'node:path';
import { git, headCommit } from '../verify/git.mjs';
import { HarnessError } from '../util/cli.mjs';
import { identityArgs } from '../committer.mjs';
import { filterDeliverableChanges } from './preflight.mjs';
import { linkNodeModules, unlinkNodeModules } from './worktree-files.mjs';

export const INTEGRATION_DIR = '_integration';

export function worktreeRoot(root, config) {
  return path.join(root, config.orchestrator?.worktreeDir ?? '.agent/worktrees');
}

export const branchExists = (root, branch) =>
  git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).code === 0;

export const isValidWorktree = (dir) =>
  fs.existsSync(path.join(dir, '.git')) &&
  git(dir, ['rev-parse', '--is-inside-work-tree'], { allowFail: true }).code === 0;

export function resetBrokenWorktree(dir) {
  if (!fs.existsSync(dir)) return;
  unlinkNodeModules(dir);
  fs.rmSync(dir, { recursive: true, force: true });
}

// Checkout là chi phí lớn nhất trước Builder (Windows: hàng chục ms/file) — ghi file song song, kết quả như cũ.
export function addWorktree(root, config, args) {
  const workers = config.orchestrator?.checkoutWorkers ?? 8;
  return git(root, ['-c', `checkout.workers=${workers}`, 'worktree', 'add', '--force', ...args]);
}

/** Nhánh tích hợp (tạo từ HEAD nếu chưa có) + worktree của nó. `pruned`: vừa prune trong lượt này. */
export function ensureIntegration(root, config) {
  const branch = config.orchestrator?.integrationBranch ?? 'harness/integration';
  const dir = path.join(worktreeRoot(root, config), INTEGRATION_DIR);
  if (!branchExists(root, branch)) git(root, ['branch', branch, 'HEAD']);
  const fresh = !isValidWorktree(dir);
  if (fresh) {
    resetBrokenWorktree(dir);
    git(root, ['worktree', 'prune']);
    addWorktree(root, config, [dir, branch]);
  }
  linkNodeModules(root, dir);
  const sync = syncIntegration(root, dir, fresh, config);
  return { branch, dir, head: sync.head, pruned: fresh, diverged: sync.diverged === true };
}

const isAncestor = (dir, a, b) => git(dir, ['merge-base', '--is-ancestor', a, b], { allowFail: true }).code === 0;

/**
 * Đưa commit mới của checkout chính vào nhánh tích hợp để worktree task không dựng trên mã/cấu hình cũ.
 * Tích hợp đi trước → giữ; đi sau → fast-forward. Hai bên lệch là bình thường (nhánh chính nhận commit state
 * sau mỗi task DONE, mã nằm trên tích hợp tới khi "Áp dụng"): chỉ merge khi phía nhánh chính có tệp ngoài state;
 * xung đột thì huỷ merge và trả `diverged` để báo người xử lý. Worktree vừa checkout chắc chắn sạch nên bỏ `status`.
 */
function syncIntegration(root, dir, fresh, config) {
  if (!fresh && git(dir, ['status', '--porcelain']).stdout.trim())
    throw new HarnessError('INTEGRATION_DIRTY', 'Worktree tích hợp có thay đổi chưa lưu');
  const integrationHead = headCommit(dir);
  const rootHead = headCommit(root);
  if (integrationHead === rootHead || !rootHead || isAncestor(dir, rootHead, integrationHead))
    return { head: integrationHead };
  if (isAncestor(dir, integrationHead, rootHead)) {
    git(dir, ['merge', '--ff-only', rootHead]);
    return { head: rootHead };
  }
  const mainSide = git(dir, ['diff', '--name-only', '-z', `${integrationHead}...${rootHead}`, '--']).stdout;
  if (!filterDeliverableChanges(mainSide.split('\0').filter(Boolean), config).length) return { head: integrationHead };
  const msg = `harness: đồng bộ ${rootHead.slice(0, 8)} từ checkout chính vào nhánh tích hợp`;
  const merged = git(dir, [...identityArgs(root), 'merge', '--no-ff', '-m', msg, rootHead], { allowFail: true });
  if (merged.code === 0) return { head: headCommit(dir) };
  git(dir, ['merge', '--abort'], { allowFail: true });
  return { head: integrationHead, diverged: true };
}
