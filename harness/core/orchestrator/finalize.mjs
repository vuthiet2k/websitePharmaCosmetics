// Hoàn tất task COMMITTABLE trong worktree: evidence bundle (ký SHA-256) → commit nhánh task kèm trailer →
// merge queue vào nhánh tích hợp → DONE + đồng bộ progress → dọn worktree. Merge hỏng → BUILDING (rollback sạch).
import path from 'node:path';
import { readJson } from '../util/fsx.mjs';
import { getTask, transition } from '../state.mjs';
import { missingChecks } from '../committer.mjs';
import { git } from '../verify/git.mjs';
import { sessionFiles } from '../rules/session.mjs';
import { isSourceFile, isTestFile } from '../rules/content-rules.mjs';
import { archiveContext } from '../archiver.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { runAcceptance } from '../evidence/acceptance/index.mjs';
import { runMutation } from '../evidence/mutation.mjs';
import { buildBundle, storeBundle, evidenceTrailer } from '../evidence/bundle.mjs';
import { commitTaskBranch, newProgressEntries, syncState, mergeIntoIntegration } from './merge-queue.mjs';
import { ensureIntegration, removeWorktree, saveActive } from './worktree.mjs';
import { enforceQuorum } from '../governance/revalidate.mjs';
import { evidenceDiff, approvalContext } from '../governance/context.mjs';
import { diffPatch } from '../verify/git.mjs';
import { sealEvidence } from '../evidence/seal.mjs';
import { evidenceUsage } from '../evidence/usage.mjs';

const stateFilesOf = (config) =>
  config.orchestrator?.stateFiles ?? ['.agent/feature_list.json', '.agent/progress.txt', '.agent/decisions.md'];

const forkPoint = (root, commit, branch) => git(root, ['merge-base', commit, branch]).stdout.trim();

/** Thu thập & ký evidence cho worktree hiện tại. */
export async function collectEvidence(oc, task, wt, profile) {
  const { config } = oc;
  const before = evidenceDiff(diffPatch(wt.dir, wt.base));
  const run = readJson(path.join(wt.dir, '.agent/state/run-state.json'), {});
  const report = readJson(path.join(sessionFiles(wt.dir).dir, 'verify-full.json'), { gates: [], changed: [] });
  const evaluator = readJson(path.join(sessionFiles(wt.dir).dir, 'evaluator.json'), null);
  const full = profile.settings.evidence === 'full';
  const acceptance = full ? await runAcceptance({ root: wt.dir, config, env: oc.env }) : null;
  const sources = report.changed.filter((f) => isSourceFile(f, config) && !isTestFile(f, config));
  const mutation = profile.settings.mutation
    ? await runMutation({
        config,
        root: wt.dir,
        files: sources,
        testCmd: config.commands?.test,
        env: oc.env,
        maxMutants: oc.maxMutants ?? 8,
      })
    : null;
  const archGate = report.gates.find((g) => g.name === 'architecture');
  const after = evidenceDiff(diffPatch(wt.dir, wt.base));
  if (before !== after) throw new Error('Source changed during evidence collection; run verification again');
  const bundle = buildBundle({
    taskId: task.id,
    runId: run.runId ?? oc.runId,
    specVersion: oc.specVersion,
    profile: profile.name,
    provider: wt.provider ?? oc.providerInfo ?? null,
    baseCommit: wt.base,
    diff: after,
    files: approvalContext(oc.root, task.id, { workRoot: wt.dir, baseCommit: wt.base }).files,
    gates: report.gates,
    acceptance,
    mutation,
    architecture: archGate ? { status: archGate.status, details: archGate.details } : null,
    evaluator,
    approval: getTask(oc.root, task.id).approval ?? null,
    approvals: getTask(oc.root, task.id).approvals ?? [],
    sandbox: config.sandbox?.enabled ? { driver: config.sandbox.driver, required: true } : null,
    healing: task.healing
      ? readJson(path.join(oc.root, '.agent/state/healing', `${task.healing.incidentId}.json`)).reproduction
      : null,
    arena: wt.arena ?? null,
    attempts: getTask(oc.root, task.id).attempts,
    costEstimateUsd: evidenceUsage(oc.root, task.id, config),
  });
  return { bundle, document: sealEvidence(bundle, config, oc.env), acceptance, mutation };
}

function gateFailure(ev, config) {
  if (ev.acceptance && ['FAIL', 'ENV'].includes(ev.acceptance.status))
    return `acceptance ${ev.acceptance.status}: ${ev.acceptance.details}`;
  const threshold = config.quality?.mutationThreshold;
  if (ev.mutation?.score !== null && ev.mutation?.score !== undefined && threshold && ev.mutation.score < threshold) {
    return `mutation score ${ev.mutation.score} < ${threshold} (đột biến sống: ${ev.mutation.survivors.length})`;
  }
  return null;
}

/**
 * @returns {Promise<{status:'DONE'|'REWORK'|'ENV'|'CHECKS_MISSING', detail?:string, commit?:string}>}
 */
export async function finalizeTask(oc, task, wt, profile) {
  const { root, config } = oc;
  const quorum = enforceQuorum(root, task.id, { workRoot: wt.dir, baseCommit: wt.base, config, env: oc.env });
  if (!quorum.ok) return { status: 'AWAITING_HUMAN_APPROVAL', detail: 'Approval quorum stale or incomplete' };
  const missing = missingChecks(getTask(root, task.id), undefined, config);
  if (missing.length) return { status: 'CHECKS_MISSING', detail: missing.join(', ') };
  const ev = await collectEvidence(oc, task, wt, profile);
  const current = enforceQuorum(root, task.id, { workRoot: wt.dir, baseCommit: wt.base, config, env: oc.env });
  if (!current.ok || current.diffHash !== ev.bundle.diffHash) {
    return { status: 'AWAITING_HUMAN_APPROVAL', detail: 'Source changed during evidence collection; verify again' };
  }
  const failure = gateFailure(ev, config);
  if (failure) {
    const env = ev.acceptance?.status === 'ENV';
    transition(root, task.id, env ? 'ENVIRONMENT_BLOCKED' : 'BUILDING', {
      evidence: { stage: 'evidence', failure },
      patch: { rework: failure },
    });
    return { status: env ? 'ENV' : 'REWORK', detail: failure };
  }
  const stored = storeBundle(
    archiveContext(root, { vaultDir: locateVaultDir(root, oc.env), config }),
    ev.bundle,
    ev.document,
  );
  const entries = newProgressEntries(wt.dir, wt.base);
  const trailers = { ...evidenceTrailer(ev.bundle), 'Harness-Profile': profile.name };
  const { commit } = commitTaskBranch(wt.dir, getTask(root, task.id), {
    stateFiles: stateFilesOf(config),
    runId: ev.bundle.runId,
    trailers,
  });
  const integration = ensureIntegration(root, config);
  const merged = await oc.queue.enqueue(() =>
    mergeIntoIntegration(integration.dir, commit, {
      env: oc.env,
      runId: ev.bundle.runId,
      from: forkPoint(root, commit, integration.branch),
    }),
  );
  oc.emit({ type: 'merge', taskId: task.id, status: merged.status, commit });
  if (merged.status !== 'MERGED') {
    const why =
      merged.status === 'CONFLICT' ? `xung đột khi nhập nhánh tích hợp` : `đỏ sau khi nhập (${merged.status})`;
    transition(root, task.id, merged.status === 'ENV' ? 'ENVIRONMENT_BLOCKED' : 'BUILDING', {
      evidence: { stage: 'merge', status: merged.status, commit },
      patch: { rework: `${why}; làm lại trên đỉnh nhánh tích hợp mới` },
    });
    removeWorktree(root, wt.dir, { branch: wt.branch, deleteBranch: true });
    saveActive(root, task.id, null);
    return {
      status: merged.status === 'ENV' ? 'ENV' : 'REWORK',
      detail: `${why}: ${(merged.detail ?? '').slice(0, 800)}`,
    };
  }
  transition(root, task.id, 'DONE', {
    evidence: {
      commit,
      integrationHead: merged.head,
      evidence: `sha256:${ev.bundle.signature.digest}`,
      stored: stored.target,
    },
    patch: { commit: merged.head, evidence: `sha256:${ev.bundle.signature.digest}` },
  });
  const done = {
    task: task.id,
    status: 'DONE',
    at: new Date().toISOString(),
    summary: `nhập ${merged.head.slice(0, 8)} vào ${integration.branch}`,
    files: [],
  };
  syncState(root, task.id, entries, { stateFiles: stateFilesOf(config), extra: [done] });
  removeWorktree(root, wt.dir, { branch: wt.branch, deleteBranch: true });
  saveActive(root, task.id, null);
  return { status: 'DONE', commit: merged.head, bundle: ev.bundle };
}
