// Chọn profile thực thi (ADR-0008, docs/03 §3.1). Harness quyết định, không phải Planner.
import { matchAny } from './util/glob.mjs';
import { autoRaiseRisk } from './risk-gate.mjs';

export const PROFILE_ORDER = ['fast-lane', 'standard', 'high-assurance'];

export function selectProfile(task, config) {
  const profiles = config.profiles ?? {};
  const { risk } = autoRaiseRisk(task, config);
  const files = task.files_allowed ?? [];
  let auto;
  if (risk === 'high') auto = 'high-assurance';
  else {
    const max = profiles['fast-lane']?.maxFilesAllowed ?? 2;
    const touchesRisky = files.some((f) => matchAny(f, config.riskPaths) || matchAny(f, config.protectedPaths));
    auto = files.length <= max && !touchesRisky ? 'fast-lane' : 'standard';
  }
  const pinned = task.profile;
  let name = auto;
  if (pinned && PROFILE_ORDER.includes(pinned)) {
    // Không cho hạ high-assurance; ghim cao hơn auto thì được.
    name = PROFILE_ORDER.indexOf(pinned) >= PROFILE_ORDER.indexOf(auto) ? pinned : auto;
  }
  if (profiles.selection && profiles.selection !== 'auto' && PROFILE_ORDER.includes(profiles.selection)) {
    const forced = profiles.selection;
    name = PROFILE_ORDER.indexOf(forced) >= PROFILE_ORDER.indexOf(name) ? forced : name;
  }
  const settings = { ...(profiles[name] ?? {}) };
  // The pipeline and interrupted worktree reconciliation must agree on mandatory review.
  const mandatory =
    risk === 'high' || config.studio?.safety === 'fintech-strict' || config.orchestrator?.forceEvaluator;
  if (mandatory) settings.evaluator = true;
  else if (config.orchestrator?.skipEvaluator === true) settings.evaluator = false;
  return { name, settings, auto, risk };
}
