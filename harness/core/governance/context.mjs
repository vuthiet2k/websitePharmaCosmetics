// Approval scope follows the actual task worktree, including new files and excluding control-plane metadata.
import crypto from 'node:crypto';
import { diffPatch, changedFiles, headCommit } from '../verify/git.mjs';
import { loadActive } from '../orchestrator/worktree.mjs';

export function evidenceDiff(patch) {
  return patch
    .split(/^(?=diff --git )/m)
    .filter((chunk) => !/^diff --git "?a\/\.agent\//.test(chunk))
    .join('');
}

export function approvalContext(root, taskId, { workRoot, baseCommit } = {}) {
  const active = loadActive(root, taskId);
  const worktree = workRoot ?? active?.dir ?? root;
  const base = baseCommit ?? active?.base ?? headCommit(worktree);
  const diff = evidenceDiff(diffPatch(worktree, base));
  return {
    workRoot: worktree,
    baseCommit: base,
    diff,
    diffHash: `sha256:${crypto.createHash('sha256').update(diff).digest('hex')}`,
    files: changedFiles(worktree, base)
      .map((f) => f.path)
      .filter((f) => !f.startsWith('.agent/')),
  };
}
