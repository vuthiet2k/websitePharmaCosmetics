// Adaptive Model Router (ADR-0011): chọn provider/model/profile/budget cho task theo telemetry lịch sử
// (stack × risk × taskType, lùi dần về ngữ cảnh rộng hơn), có fallback khi chạm trần ngân sách hoặc lỗi môi trường.
import { selectProfile, PROFILE_ORDER } from '../profiles.mjs';
import { autoRaiseRisk } from '../risk-gate.mjs';
import { inferTaskType } from './task-type.mjs';

const SUCCESS = new Set(['DONE', 'AWAITING_HUMAN_APPROVAL', 'COMMITTABLE']);

export function routerCandidates(config) {
  const r = config.router ?? {};
  if (r.candidates?.length) return r.candidates.map((c) => (typeof c === 'string' ? { provider: c } : c));
  return [{ provider: config.providers?.builder ?? 'claude-code' }];
}

/** Thống kê một ứng viên trên tập hàng telemetry (Laplace smoothing để ít mẫu không lấn át). */
export function candidateStats(rows) {
  const n = rows.length;
  const ok = rows.filter((r) => SUCCESS.has(r.outcome)).length;
  const first = rows.filter((r) => r.passFirstTry).length;
  const env = rows.filter((r) => r.outcome === 'ENVIRONMENT_BLOCKED').length;
  const cost = rows.reduce((s, r) => s + (r.costEstimate ?? 0), 0);
  const attempts = rows.reduce((s, r) => s + (r.attempts ?? 1), 0);
  return {
    n,
    success: (ok + 1) / (n + 2),
    passFirstTry: (first + 1) / (n + 2),
    envRate: n ? env / n : 0,
    avgCost: n ? cost / n : null,
    avgAttempts: n ? attempts / n : null,
  };
}

const LEVELS = [['stack', 'risk', 'taskType'], ['stack', 'risk'], ['risk'], []];

/** Ngữ cảnh cụ thể nhất có ≥ minSamples mẫu cho ứng viên. */
export function contextRows(rows, ctx, provider, minSamples) {
  for (const level of LEVELS) {
    const hit = rows.filter((r) => r.provider === provider && level.every((k) => r[k] === ctx[k]));
    if (hit.length >= minSamples) return { level: level.join('×') || 'global', rows: hit };
  }
  return { level: 'prior', rows: [] };
}

/**
 * @param {{task:object, config:object, rows:object[], spent?:number, exclude?:string[]}} input
 * @returns {{provider:string, model?:string, profile:string, budget:object, reason:string, scores:object[],
 *   fallback:string[], context:object}}
 */
export function route({ task, config, rows = [], spent = 0, exclude = [] }) {
  const r = config.router ?? {};
  const minSamples = r.minSamples ?? 3;
  const costWeight = r.costWeight ?? 0.2;
  const ctx = { stack: config.adapter, risk: autoRaiseRisk(task, config).risk, taskType: inferTaskType(task, config) };
  const cands = routerCandidates(config);
  const scored = cands.map((c, i) => {
    const sel = contextRows(rows, ctx, c.provider, minSamples);
    const s = candidateStats(sel.rows);
    const expectedCost = s.avgCost ?? c.expectedCostUsd ?? 0;
    return { ...c, index: i, level: sel.level, ...s, expectedCost };
  });
  const maxCost = Math.max(...scored.map((s) => s.expectedCost), 1e-9);
  for (const s of scored) {
    const quality = 0.6 * s.success + 0.4 * s.passFirstTry - 0.5 * s.envRate;
    s.score = Number((quality - costWeight * (s.expectedCost / maxCost)).toFixed(4));
  }
  const cap = r.maxCostUsdPerRun ?? config.budget?.maxCostUsdPerRun ?? null;
  const reasons = [];
  let pool = scored.filter((s) => !exclude.includes(s.provider));
  if (pool.length < scored.length) reasons.push(`loại do lỗi môi trường: ${exclude.join(', ')}`);
  if (!pool.length) pool = scored;
  if (cap !== null) {
    const affordable = pool.filter((s) => spent + s.expectedCost <= cap);
    if (affordable.length < pool.length) reasons.push(`trần ngân sách ${cap} USD (đã dùng ${spent.toFixed(4)})`);
    pool = affordable.length ? affordable : [pool.reduce((a, b) => (b.expectedCost < a.expectedCost ? b : a))];
  }
  const ranked = [...pool].sort((a, b) => b.score - a.score || a.index - b.index);
  const best = ranked[0];
  if (!reasons.length) {
    reasons.push(best.level === 'prior' ? 'chưa đủ telemetry — dùng thứ tự cấu hình' : `telemetry ${best.level}`);
  }
  const base = selectProfile(task, config);
  let profile = base.name;
  const escalateBelow = r.escalateBelow ?? 0.5;
  if (best.level !== 'prior' && best.passFirstTry < escalateBelow && profile === 'fast-lane') {
    profile = 'standard';
    reasons.push(`passFirstTry ${best.passFirstTry.toFixed(2)} < ${escalateBelow} → nâng profile`);
  }
  const budget = config.budget ?? {};
  const attemptsHint = best.avgAttempts ? Math.ceil(best.avgAttempts) + 1 : (budget.maxAttemptsPerTask ?? 3);
  return {
    provider: best.provider,
    model: best.model,
    profile: PROFILE_ORDER.includes(profile) ? profile : base.name,
    budget: {
      maxAttempts: Math.min(budget.maxAttemptsPerTask ?? 3, Math.max(2, attemptsHint)),
      expectedCostUsd: Number(best.expectedCost.toFixed(4)),
    },
    reason: reasons.join('; '),
    scores: scored.map(({ provider, model, level, n, score, expectedCost }) => ({
      provider,
      model,
      level,
      n,
      score,
      expectedCost,
    })),
    fallback: ranked.slice(1).map((s) => s.provider),
    context: ctx,
  };
}
