// Orchestrator DAG (ADR-0006): control plane duy nhất (orchestrator.lock) ở checkout chính; chạy song song tối đa
// maxParallel task độc lập trong worktree riêng; merge queue tuần tự; tiếp tục task đã được người duyệt.
import path from 'node:path';
import { appendLine, newRunId, readText } from '../util/fsx.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { acquire } from '../util/mutex.mjs';
import { projectPaths } from '../paths.mjs';
import { loadConfig } from '../config.mjs';
import { loadFeatureList } from '../state.mjs';
import { git } from '../verify/git.mjs';
import { assertDag, pickBatch, starvedBy } from './dag.mjs';
import { createMergeQueue } from './merge-queue.mjs';
import { runTask } from './runner.mjs';
import { closeSandboxes } from './execution.mjs';
import { telemetryRow, eventCost } from './telemetry.mjs';
import { queryTelemetry, recordTelemetry } from '../memory/telemetry.mjs';

const TERMINAL = ['DONE', 'BLOCKED', 'CANCELLED', 'AWAITING_HUMAN_APPROVAL', 'ENVIRONMENT_BLOCKED'];

function assertClean(root, config) {
  // stateFiles thuộc control plane (harness/người duyệt ghi) — được commit ở commit trạng thái `<id>: state`.
  const ignore = [
    '.agent/state',
    '.agent/worktrees',
    '.agent/cache',
    '.agent/spool',
    ...(config.orchestrator?.stateFiles ?? []),
  ];
  const dirty = git(root, ['status', '--porcelain'])
    .stdout.split('\n')
    .filter(Boolean)
    .filter((l) => !ignore.some((p) => l.slice(3).startsWith(p)));
  if (dirty.length) {
    throw new HarnessError('DIRTY_TREE', `Checkout chính chưa sạch (${dirty.length} file) — commit hoặc stash trước`, {
      details: dirty.slice(0, 20),
    });
  }
  return config;
}

/**
 * @param {{root:string, providers:{builder:object, evaluator?:object, specTest?:object}, arenaProviders?:object[],
 *   providerPool?:Record<string, object>, config?:object, env?:object, maxParallel?:number, maxMutants?:number,
 *   onEvent?:Function, brainVersion?:string}} opts
 */
export async function runDag(opts) {
  const root = opts.root;
  const config = assertClean(root, opts.config ?? loadConfig(root));
  const p = projectPaths(root);
  const release = acquire(path.join(p.state, 'orchestrator.lock'), { owner: 'orchestrator', timeoutMs: 2000 });
  const runId = newRunId('D');
  const started = Date.now();
  const log = path.join(p.state, 'run-log.jsonl');
  const events = [];
  let running = 0;
  let maxConcurrent = 0;
  const emit = (e) => {
    const ev = { at: new Date().toISOString(), runId, ...e };
    events.push(ev);
    if (oc) oc.spent += eventCost(ev, config);
    appendLine(log, JSON.stringify(ev));
    opts.onEvent?.(ev);
  };
  let oc = null;
  const candidates = opts.arenaProviders ?? [];
  const pool = { ...(opts.providerPool ?? {}) };
  if (!Object.keys(pool).length) pool[opts.providers.builder.name] = opts.providers.builder;
  const env = opts.env ?? {};
  const count = config.profiles?.['high-assurance']?.arenaCandidates ?? 3;
  oc = {
    root,
    config,
    env,
    pool,
    router: Boolean(config.router?.enabled),
    telemetryRows: [],
    spent: 0,
    excluded: new Set(),
    runId,
    emit,
    queue: createMergeQueue(),
    providers: opts.providers,
    maxMutants: opts.maxMutants,
    specVersion: readText(path.join(root, '.agent/harness.lock.json'), '{}').match(/"specVersion":\s*"([^"]+)"/)?.[1],
    arenaCandidates: (candidates.length ? candidates : Array.from({ length: count }, () => opts.providers.builder))
      .slice(0, Math.max(count, candidates.length))
      .map((provider, i) => ({ provider, label: `c${i + 1}` })),
  };
  const budget = config.budget ?? {};
  const maxParallel = opts.maxParallel ?? config.orchestrator?.maxParallel ?? 3;
  const maxTasks = budget.maxTasksPerRun ?? Infinity;
  const deadline = started + (budget.maxWallClockMin ?? 45) * 60000;
  const inflight = new Map();
  const results = {};
  let launched = 0;
  try {
    assertDag(loadFeatureList(root).tasks);
    if (oc.router) oc.telemetryRows = await queryTelemetry(root, {}, { env });
    emit({ type: 'run-start', maxParallel });
    const launch = (task) => {
      launched += 1;
      running += 1;
      maxConcurrent = Math.max(maxConcurrent, running);
      const pr = runTask(oc, task)
        .catch((err) => ({ id: task.id, status: 'ERROR', detail: `${err.code ?? 'ERROR'}: ${err.message}` }))
        .then(async (r) => {
          const row = telemetryRow(oc, task.id, r, events);
          if (row) {
            await recordTelemetry(root, row, { env, config }).catch((err) =>
              emit({ type: 'telemetry-error', taskId: task.id, message: err.message }),
            );
          }
          running -= 1;
          inflight.delete(task.id);
          results[task.id] = r;
          emit({ type: 'task-end', taskId: task.id, status: r.status, detail: r.detail });
          return r;
        });
      inflight.set(task.id, pr);
    };
    const approved = loadFeatureList(root).tasks.filter((t) => t.status === 'COMMITTABLE');
    for (const t of approved)
      if ((!opts.resumeTaskId || t.id === opts.resumeTaskId) && (!opts.onlyTaskId || t.id === opts.onlyTaskId))
        launch(t);
    if (opts.resumeTaskId) {
      const task = loadFeatureList(root).tasks.find((t) => t.id === opts.resumeTaskId);
      if (task?.status === 'BUILDING' && task.requiredRework?.length) launch(task);
    }
    for (;;) {
      const tasks = loadFeatureList(root).tasks;
      const slots = Math.min(maxParallel - inflight.size, maxTasks - launched);
      const canStart = Date.now() < deadline && slots > 0;
      const batch =
        canStart && !opts.resumeTaskId
          ? pickBatch(
              tasks.filter((t) => !opts.onlyTaskId || t.id === opts.onlyTaskId),
              [...inflight.keys()],
              slots,
            )
          : [];
      for (const t of batch) launch(t);
      if (!inflight.size) break;
      await Promise.race(inflight.values());
    }
    const tasks = loadFeatureList(root).tasks;
    const summary = {
      runId,
      status: tasks.every((t) => t.status === 'DONE') ? 'COMPLETE' : 'PARTIAL',
      results,
      tasks: Object.fromEntries(tasks.map((t) => [t.id, t.status])),
      awaiting: tasks.filter((t) => t.status === 'AWAITING_HUMAN_APPROVAL').map((t) => t.id),
      blocked: tasks.filter((t) => t.status === 'BLOCKED').map((t) => t.id),
      starved: starvedBy(tasks),
      pending: tasks.filter((t) => !TERMINAL.includes(t.status)).map((t) => t.id),
      maxConcurrent,
      durationMs: Date.now() - started,
    };
    emit({ type: 'run-end', status: summary.status, maxConcurrent });
    return { ...summary, events };
  } finally {
    try {
      await closeSandboxes(oc);
    } finally {
      release();
    }
  }
}

export function exitForRun(summary) {
  if (summary.status === 'COMPLETE') return EXIT.OK;
  if (summary.awaiting.length) return EXIT.HUMAN;
  if (Object.values(summary.results).some((r) => r.status === 'ENVIRONMENT_BLOCKED')) return EXIT.ENV;
  return EXIT.FAIL;
}
