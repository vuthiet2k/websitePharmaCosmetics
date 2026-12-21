// Reasoning Budget Routing (Phase 3 / EC-3.1): route high/medium/low reasoning effort by role & complexity.

export const VALID_EFFORTS = ['low', 'medium', 'high'];

const THINKING_BUDGETS = {
  low: 1024,
  medium: 4096,
  high: 16384,
};

function normalizeEffort(value) {
  const v = String(value ?? '')
    .trim()
    .toLowerCase();
  return VALID_EFFORTS.includes(v) ? v : null;
}

/**
 * Resolve reasoning effort for a provider invocation:
 * - planner / ai-manager / multi-dependency / high-risk -> high
 * - builder (narrow scope, normal risk) -> medium (escalates to high on retry attempt >= 2)
 * - evaluator / spec-test / fast-lane single-shot / summary -> low (or medium for high-risk evaluator)
 */
export function resolveReasoningBudget({ role, task, config, attempt = 1, singleShot = false } = {}) {
  const overrides = config?.router?.reasoning ?? {};
  const explicit = normalizeEffort(overrides[role] ?? task?.reasoning_effort);
  if (explicit) return { effort: explicit, reason: 'config-override' };

  const highRisk = task?.risk === 'high';
  const depCount = (task?.depends_on ?? []).length;
  const fileCount = (task?.files_allowed ?? []).length;
  const r = String(role ?? 'builder').toLowerCase();

  if (r === 'planner' || r === 'manager' || r === 'ai-manager') {
    const effort = highRisk || depCount > 0 || fileCount > 3 ? 'high' : 'medium';
    return { effort, reason: `${r}-complexity` };
  }
  if (r === 'builder') {
    if (singleShot && !highRisk && attempt <= 1) return { effort: 'low', reason: 'single-shot-fast-lane' };
    if (highRisk || attempt >= 2 || depCount >= 2) return { effort: 'high', reason: 'builder-escalation' };
    return { effort: 'medium', reason: 'builder-standard' };
  }
  if (r === 'evaluator' || r === 'spec-test') {
    return { effort: highRisk ? 'medium' : 'low', reason: `${r}-default` };
  }
  return { effort: 'low', reason: 'summary-default' };
}

export function reasoningToThinkingBudget(effort) {
  const norm = normalizeEffort(effort);
  return norm ? THINKING_BUDGETS[norm] : null;
}
