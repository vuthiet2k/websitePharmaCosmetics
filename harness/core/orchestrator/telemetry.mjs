// Ghép bản ghi telemetry của 1 task từ sự kiện của lần chạy (ADR-0011).
import { canTransition, getTask, transition } from '../state.mjs';
import { autoRaiseRisk } from '../risk-gate.mjs';
import { inferTaskType } from '../router/task-type.mjs';
import { estimateCost } from '../memory/telemetry.mjs';

const OK_FINISH = new Set(['COMMITTABLE', 'AWAITING_HUMAN_APPROVAL', 'EVALUATOR_PENDING']);

export function reportTaskError(oc, id, err) {
  const detail = `${err.code ?? 'ERROR'}: ${err.message}`;
  oc.emit({ type: 'task-error', taskId: id, code: err.code, detail, stack: err.stack });
  if (err.code === 'BUDGET_EXCEEDED') {
    const { status: stage } = getTask(oc.root, id);
    if (canTransition(stage, 'ENVIRONMENT_BLOCKED') && stage !== 'AWAITING_HUMAN_APPROVAL') {
      const evidence = { stage, reason: err.code };
      transition(oc.root, id, 'ENVIRONMENT_BLOCKED', { config: oc.config, evidence });
    }
    return { id, status: 'ENVIRONMENT_BLOCKED', detail };
  }
  return { id, status: err.code === 'RUN_PAUSED' ? 'PAUSED' : 'ERROR', detail };
}

/** Chi phí ước tính của một sự kiện provider/arena. */
export function eventCost(e, config) {
  if (e.type === 'provider') return estimateCost(e.usage, e.model, config);
  if (e.type === 'arena') return (e.results ?? []).reduce((s, r) => s + estimateCost(r.usage, r.provider, config), 0);
  return 0;
}

/** @returns {object|null} null khi task không bắt đầu trong lần chạy này (vd chỉ nhập sau duyệt). */
export function telemetryRow(oc, taskId, result, events) {
  const mine = events.filter((e) => e.taskId === taskId);
  const start = mine.find((e) => e.type === 'start');
  if (!start) return null;
  const task = getTask(oc.root, taskId);
  const arena = mine.find((e) => e.type === 'arena');
  const builders = mine.filter((e) => e.type === 'provider' && e.role === 'builder');
  const lastBuilder = builders.at(-1);
  const failures = mine.filter(
    (e) => (e.type === 'finish' && !OK_FINISH.has(e.status)) || (e.type === 'finalize' && e.status !== 'DONE'),
  );
  const codes = new Set();
  for (const e of mine) {
    // emitFinish gửi cả cổng PASS để Studio hiển thị; telemetry chỉ ghi cổng hỏng (sự kiện cũ không có status).
    const failedGates = (e.gates ?? []).filter((g) => !['PASS', 'SKIP'].includes(g.status));
    if (e.type === 'finish') for (const g of failedGates) codes.add(`gate:${g.name}`);
    if (e.type === 'finish' && e.status === 'REJECTED') codes.add('verdict:REJECT');
    if (e.type === 'finalize' && e.status !== 'DONE') codes.add(`finalize:${String(e.detail).split(/[ :]/)[0]}`);
    if (e.type === 'provider' && e.failure) codes.add(`provider:${e.failure.code}`);
    if (e.type === 'blocked') codes.add('circuit-breaker');
  }
  const outcome = result.status === 'REWORK' ? 'BUILDING' : result.status;
  return {
    at: new Date().toISOString(),
    runId: oc.runId,
    taskId,
    stack: oc.config.adapter ?? null,
    risk: autoRaiseRisk(task, oc.config).risk,
    taskType: inferTaskType(task, oc.config),
    profile: start.profile,
    provider: arena?.winnerProvider?.name ?? lastBuilder?.provider ?? null,
    model: arena?.winnerProvider?.model ?? lastBuilder?.model ?? null,
    attempts: task.attempts ?? 1,
    durationMs: Date.parse(new Date().toISOString()) - Date.parse(start.at),
    costEstimate: Number(mine.reduce((s, e) => s + eventCost(e, oc.config), 0).toFixed(6)),
    passFirstTry: failures.length === 0 && ['DONE', 'AWAITING_HUMAN_APPROVAL'].includes(outcome),
    outcome,
    errorCodes: [...codes].sort(),
  };
}

// So sánh hai giai đoạn (vd trước/sau chuẩn hoá prompt cache) từ sự kiện provider thật trong run-log.
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (x, d = 0) => (x === null ? null : Number(x.toFixed(d)));
const spread = (xs, d = 0) => ({ median: round(median(xs), d), mean: round(mean(xs), d) });
const cachedOf = (usage = {}) => usage.cachedTokens ?? usage.cacheReadTokens;
const cut = (b, a) => (b && a !== null ? round(1 - a / b, 3) : null);

function parseBound(value, flag) {
  const ms = Date.parse(value);
  if (!value || !Number.isFinite(ms)) {
    throw Object.assign(new Error(`${flag} cần thời điểm ISO hợp lệ`), { code: 'USAGE' });
  }
  return ms;
}

function windowStats(calls, rows, config) {
  const used = calls.filter((e) => (e.usage?.inputTokens ?? 0) > 0);
  const runs = new Map();
  for (const e of used) {
    const key = `${e.runId}|${e.taskId}`;
    const run = runs.get(key) ?? { input: 0, cost: 0 };
    run.input += e.usage.inputTokens;
    run.cost += eventCost(e, config);
    runs.set(key, run);
  }
  const reported = used.filter((e) => typeof cachedOf(e.usage) === 'number');
  const cacheInput = reported.reduce((s, e) => s + e.usage.inputTokens, 0);
  const cacheRead = reported.reduce((s, e) => s + cachedOf(e.usage), 0);
  const passed = rows.filter((r) => r.passFirstTry).length;
  return {
    calls: used.length,
    emptyCalls: calls.length - used.length,
    taskRuns: runs.size,
    tasks: [...new Set(used.map((e) => e.taskId))].sort(),
    models: [...new Set(used.map((e) => `${e.provider}/${e.model}`))].sort(),
    inputTokensPerCall: spread(used.map((e) => e.usage.inputTokens)),
    inputTokensPerTaskRun: spread([...runs.values()].map((r) => r.input)),
    costPerTaskRun: spread(
      [...runs.values()].map((r) => r.cost),
      4,
    ),
    cacheReadShare: cacheInput ? round(cacheRead / cacheInput, 3) : null,
    cacheReportedCalls: reported.length,
    attempt1: { runs: rows.length, passed, rate: rows.length ? round(passed / rows.length, 3) : null },
  };
}

function comparisonGaps(b, a, minSamples) {
  const gaps = [];
  if (b.taskRuns < minSamples || a.taskRuns < minSamples) {
    gaps.push(`Cần >= ${minSamples} lượt task mỗi giai đoạn (trước ${b.taskRuns}, sau ${a.taskRuns}).`);
  }
  if (b.models.join() !== a.models.join()) {
    gaps.push(`Provider/model khác nhau: trước ${b.models.join(', ')}; sau ${a.models.join(', ')}.`);
  }
  if (!b.tasks.some((t) => a.tasks.includes(t))) gaps.push('Không có task chung giữa hai giai đoạn (không cùng việc).');
  if (!a.cacheReportedCalls) gaps.push('Provider không báo riêng token đọc cache: không đo được tỉ lệ cache.');
  if (!a.attempt1.runs || !b.attempt1.runs) gaps.push('Thiếu dòng telemetry để tính tỉ lệ đạt lần 1.');
  return gaps;
}

/**
 * So sánh trước (at < before) và sau (at >= after); khoảng giữa hai mốc bị bỏ qua.
 * @param {object[]} events sự kiện run-log; @param {object[]} rows dòng telemetry (runs.jsonl)
 * @param {{before:string, after:string, role?:string, provider?:string, minSamples?:number, target?:number}} opts
 */
export function compareTelemetry(events, rows, opts = {}, config = {}) {
  const [beforeMs, afterMs] = [parseBound(opts.before, '--before'), parseBound(opts.after, '--after')];
  const { role, provider, minSamples = 5, target = 0.5 } = opts;
  const calls = events.filter(
    (e) => e.type === 'provider' && e.usage && (!role || e.role === role) && (!provider || e.provider === provider),
  );
  const taskRows = rows.filter((r) => !String(r.runId).startsWith('PLAN-') && (!provider || r.provider === provider));
  const pick = (list, test) => list.filter((x) => test(Date.parse(x.at)));
  const [isBefore, isAfter] = [(ms) => ms < beforeMs, (ms) => ms >= afterMs];
  const b = windowStats(pick(calls, isBefore), pick(taskRows, isBefore), config);
  const a = windowStats(pick(calls, isAfter), pick(taskRows, isAfter), config);
  const reduction = {
    inputTokensPerCallMedian: cut(b.inputTokensPerCall.median, a.inputTokensPerCall.median),
    inputTokensPerTaskRunMedian: cut(b.inputTokensPerTaskRun.median, a.inputTokensPerTaskRun.median),
    costPerTaskRunMedian: cut(b.costPerTaskRun.median, a.costPerTaskRun.median),
    costPerTaskRunMean: cut(b.costPerTaskRun.mean, a.costPerTaskRun.mean),
  };
  const gaps = comparisonGaps(b, a, minSamples);
  const noPassDrop = a.attempt1.rate !== null && b.attempt1.rate !== null && a.attempt1.rate >= b.attempt1.rate;
  const cheaper = reduction.inputTokensPerTaskRunMedian >= target && reduction.costPerTaskRunMedian >= target;
  return {
    filter: { before: opts.before, after: opts.after, role: role ?? null, provider: provider ?? null },
    before: b,
    after: a,
    reduction,
    verdict: { target, comparable: gaps.length === 0, met: gaps.length === 0 && cheaper && noPassDrop, gaps },
  };
}
