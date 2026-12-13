// Vòng đời 1 task trong DAG: worktree → (Spec-Test) → (Arena) → Builder → finish (cổng) → Evaluator → risk →
// AWAITING (dừng chờ người) | finalize. Circuit breaker: hết attempt hoặc cùng chữ ký lỗi lặp → BLOCKED.
import fs from 'node:fs';
import path from 'node:path';
import { writeJson } from '../util/fsx.mjs';
import { getTask, transition } from '../state.mjs';
import { startTask, finishTask } from '../pipeline.mjs';
import { selectProfile } from '../profiles.mjs';
import { routeBuilder, nextFallback } from './routing.mjs';
import { sessionFiles } from '../rules/session.mjs';
import { diffPatch } from '../verify/git.mjs';
import { archiveContext, writeArtifact } from '../archiver.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { createTaskWorktree, loadActive, saveActive, removeWorktree } from './worktree.mjs';
import { callProvider } from './execution.mjs';
import { runArena } from './arena.mjs';
import { finalizeTask } from './finalize.mjs';
import { specTests } from './spec-tests.mjs';

function archiveFailedDiff(oc, task, wt, runId) {
  const ctx = archiveContext(oc.root, { vaultDir: locateVaultDir(oc.root, oc.env), config: oc.config });
  writeArtifact({ ...ctx, append: false }, `failed-diffs/${task.id}-${runId}.patch`, diffPatch(wt.dir, wt.base));
}

function breaker(oc, task, signatures) {
  const budget = oc.config.budget ?? {};
  const t = getTask(oc.root, task.id);
  const last = signatures.at(-1);
  const same = signatures.filter((s) => s === last).length;
  if (last !== undefined && same >= (budget.sameErrorHashLimit ?? 2))
    return `cùng lỗi lặp ${same} lần (circuit breaker)`;
  if (t.attempts > (budget.maxAttemptsPerTask ?? 3)) return `hết ${budget.maxAttemptsPerTask ?? 3} attempt`;
  return null;
}

async function evaluate(oc, task, wt, report) {
  const r = await callProvider(oc, oc.providers.evaluator, 'evaluator', task, wt, { baseCommit: wt.base, report });
  if (r.failure?.kind === 'ENVIRONMENT') return { env: true };
  const verdict = r.verdict ?? {
    verdict: 'REJECT',
    issues: ['Evaluator không trả verdict hợp lệ'],
    requiredRework: ['làm lại'],
    confidence: 0,
  };
  writeJson(sessionFiles(wt.dir).verdict, { taskId: task.id, ...verdict, via: r.provider });
  writeJson(path.join(sessionFiles(wt.dir).dir, 'evaluator.json'), {
    ...verdict,
    provider: r.provider,
    model: r.model,
  });
  return { env: false };
}

/** @returns {Promise<{id:string, status:string, detail?:string}>} */
export async function runTask(oc, taskIn) {
  const { root, config } = oc;
  const id = taskIn.id;
  let task = getTask(root, id);
  let wt = loadActive(root, id) ?? createTaskWorktree(root, config, id);
  saveActive(root, id, wt);
  if (task.status === 'COMMITTABLE') return { id, ...(await finalizeTask(oc, task, wt, selectProfile(task, config))) };
  const routed = routeBuilder(oc, task);
  task = getTask(root, id);
  const profile = selectProfile(task, config);
  oc.emit({ type: 'start', taskId: id, profile: profile.name });
  startTask(root, id, { workRoot: wt.dir, config, runId: oc.runId });
  if (profile.settings.specTest) await specTests(oc, task, wt);
  let built = false;
  if (profile.settings.arena && !task.healing && oc.arenaCandidates?.length) {
    const arena = await runArena(oc, getTask(root, id), { base: wt.base });
    if (arena.winner) {
      removeWorktree(root, wt.dir, { branch: wt.branch, deleteBranch: true });
      wt = {
        dir: arena.winner.dir,
        branch: arena.winner.branch,
        base: wt.base,
        arena: arena.results,
        provider: { name: arena.winner.provider, model: arena.winner.model, candidate: arena.winner.label },
      };
      built = true;
      saveActive(root, id, wt);
    }
  }
  const signatures = [];
  for (;;) {
    if (!built) {
      const b = await callProvider(oc, routed.provider, 'builder', task, wt);
      wt.provider ??= { name: b.provider, model: b.model };
      if (b.failure?.kind === 'ENVIRONMENT') {
        oc.excluded.add(b.provider);
        const alt = nextFallback(oc, routed);
        if (alt) {
          oc.emit({ type: 'fallback', taskId: id, from: b.provider, to: alt.name, reason: b.failure.code });
          routed.provider = alt;
          wt.provider = null;
          continue;
        }
        transition(root, id, 'ENVIRONMENT_BLOCKED', { evidence: { stage: 'builder', failure: b.failure } });
        return { id, status: 'ENVIRONMENT_BLOCKED', detail: b.failure.code };
      }
    }
    built = false;
    saveActive(root, id, wt);
    let r = await finishTask(root, id, { workRoot: wt.dir, config, env: oc.env });
    if (r.status === 'EVALUATOR_PENDING') {
      const ev = await evaluate(oc, task, wt, r.report);
      if (ev.env) {
        transition(root, id, 'ENVIRONMENT_BLOCKED', { evidence: { stage: 'evaluator' } });
        return { id, status: 'ENVIRONMENT_BLOCKED' };
      }
      r = await finishTask(root, id, { workRoot: wt.dir, config, env: oc.env });
    }
    const gates = (r.report?.gates ?? []).filter((g) => !['PASS', 'SKIP'].includes(g.status));
    oc.emit({
      type: 'finish',
      taskId: id,
      status: r.status,
      attempt: getTask(root, id).attempts,
      gates: gates.map((g) => ({
        name: g.name,
        status: g.status,
        details: g.details,
        tail: (g.tail ?? '').slice(0, 1500),
      })),
    });
    if (r.status === 'ENVIRONMENT_BLOCKED') return { id, status: r.status };
    if (r.status === 'AWAITING_HUMAN_APPROVAL') return { id, status: r.status, reasons: r.reasons };
    if (r.status === 'COMMITTABLE') {
      const f = await finalizeTask(oc, getTask(root, id), wt, profile);
      oc.emit({ type: 'finalize', taskId: id, status: f.status, detail: f.detail });
      if (f.status === 'AWAITING_HUMAN_APPROVAL') return { id, status: f.status, detail: f.detail };
      if (f.status === 'DONE' || f.status === 'ENV')
        return { id, status: f.status === 'ENV' ? 'ENVIRONMENT_BLOCKED' : 'DONE', detail: f.detail };
      signatures.push(`finalize:${f.detail}`);
      if (!fs.existsSync(path.join(wt.dir, '.git')))
        wt = { ...createTaskWorktree(root, config, id), provider: wt.provider };
      saveActive(root, id, wt);
    } else {
      signatures.push(r.signature ?? `verdict:${(r.verdict?.issues ?? []).join('|')}`);
      archiveFailedDiff(oc, task, wt, `${oc.runId}-a${getTask(root, id).attempts}`);
    }
    const stop = breaker(oc, task, signatures);
    if (stop) {
      transition(root, id, 'BLOCKED', {
        evidence: { stage: 'circuit-breaker', reason: stop, signatures: signatures.length },
      });
      oc.emit({ type: 'blocked', taskId: id, reason: stop });
      return { id, status: 'BLOCKED', detail: stop };
    }
    task = getTask(root, id);
    startTask(root, id, { workRoot: wt.dir, config, runId: oc.runId });
  }
}
