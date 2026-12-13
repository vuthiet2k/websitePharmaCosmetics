// Ngữ cảnh verify: task, baseCommit, file đổi, phân loại file do harness sở hữu (không tính vào scope).
import { readJson } from '../util/fsx.mjs';
import { matchAny } from '../util/glob.mjs';
import { projectPaths } from '../paths.mjs';
import { loadFeatureList } from '../state.mjs';
import { isGitRepo, headCommit, changedFiles } from './git.mjs';

// File harness ghi trong lúc chạy (state machine, discover, lock) — không phải thay đổi của Builder.
export const HARNESS_OWNED = [
  '.agent/feature_list.json',
  '.agent/state/**',
  '.agent/harness.lock.json',
  '.agent/cache/**',
  '.agent/spool/**',
  '.agent/worktrees/**',
];

export function isHarnessOwned(rel) {
  return matchAny(rel, HARNESS_OWNED);
}

export function buildVerifyContext({ root, config, mode = 'full', env = process.env, runId, taskId }) {
  const p = projectPaths(root);
  const run = readJson(p.runState, null);
  const id = taskId ?? run?.taskId ?? null;
  const snapshot = run?.task?.id === id ? run.task : null;
  const task = id ? (snapshot ?? loadFeatureList(root).tasks.find((t) => t.id === id) ?? null) : null;
  const git = isGitRepo(root);
  const baseCommit = run?.baseCommit ?? (git ? headCommit(root) : null);
  const changed = git ? changedFiles(root, baseCommit ?? 'HEAD') : [];
  const builderChanged = changed.filter((c) => !isHarnessOwned(c.path));
  return { root, config, mode, env, runId, task, run, git, baseCommit, changed, builderChanged, paths: p };
}
