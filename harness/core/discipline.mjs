// Bootstrap relaxes discovery and scope only in an orchestrator-owned data plane.
import { readJson } from './util/fsx.mjs';
import { projectPaths } from './paths.mjs';
import { matchAny } from './util/glob.mjs';

// harness-allow G11 — immutable self-update boundaries from ADR-0027.
export const HARD_LOCKED = [
  'core/verify/**',
  'core/rules/**',
  'core/hooks/**',
  '.claude/**',
  'harness/**',
  'tests/protected/**',
  'harness.config.json',
  'harness.overrides.json',
  '.agent/feature_list.json',
  '.agent/state/**',
];

export const isHardLocked = (file) => matchAny(file, HARD_LOCKED);

export function worktreeBootstrap(root, config) {
  return (
    Boolean(readJson(projectPaths(root).runState, null)?.stateRoot) && config.discipline?.bootstrapInWorktree === true
  );
}
