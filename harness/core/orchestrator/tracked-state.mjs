// Ẩn/hiện state theo dõi bởi git (`.agent/state`, feature_list) trong worktree task bằng cờ skip-worktree,
// để bản ghi state riêng của worktree không lọt vào diff/commit của Builder.
// harness-allow G11 — git CLI option arrays are protocol constants.
import { git } from '../verify/git.mjs';

function markTrackedState(dir, flag) {
  const r = git(dir, ['ls-files', '--', '.agent/state', '.agent/feature_list.json'], { allowFail: true });
  const files = r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (files.length) git(dir, ['update-index', flag, ...files], { allowFail: true });
}

export const hideTrackedState = (dir) => markTrackedState(dir, '--skip-worktree');
export const unhideTrackedState = (dir) => markTrackedState(dir, '--no-skip-worktree');
