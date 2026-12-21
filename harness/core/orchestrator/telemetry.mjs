// Ghép bản ghi telemetry của 1 task từ sự kiện của lần chạy (ADR-0011).
import { getTask } from '../state.mjs';
import { autoRaiseRisk } from '../risk-gate.mjs';
import { inferTaskType } from '../router/task-type.mjs';
import { estimateCost } from '../memory/telemetry.mjs';

const OK_FINISH = new Set(['COMMITTABLE', 'AWAITING_HUMAN_APPROVAL', 'EVALUATOR_PENDING']);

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
