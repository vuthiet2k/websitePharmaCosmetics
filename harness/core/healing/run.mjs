// An incident is repaired in an isolated task worktree; signed evidence opens a draft PR for human quorum.
import path from 'node:path';
import { readJson } from '../util/fsx.mjs';
import { addTasks, getTask, transition } from '../state.mjs';
import { runDag } from '../orchestrator/index.mjs';
import { loadActive } from '../orchestrator/worktree.mjs';
import { collectEvidence } from '../orchestrator/finalize.mjs';
import { selectProfile } from '../profiles.mjs';
import { createGitHub } from '../forge/github.mjs';
import { syncPullRequest } from '../forge/tasks.mjs';
import { archiveContext } from '../archiver.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { storeBundle } from '../evidence/bundle.mjs';
import { incidentFile } from './ingest.mjs';
import { proveRepair, updateIncident } from './reproduction.mjs';

export async function runHealing({ root, incidentId, config, env = process.env, providers, forge }) {
  if (!['human', 'harness'].includes(env.HARNESS_ROLE ?? 'harness')) throw new Error('Host controller required');
  if (!config.sandbox?.enabled) throw new Error('Healing requires an enabled sandbox');
  if (!config.evidence?.requireSigning || config.evidence.algorithm !== 'ed25519')
    throw new Error('Healing requires trusted Ed25519 evidence');
  if (!providers?.specTest || !providers?.builder || !providers?.evaluator)
    throw new Error('Healing requires Spec-Test, Builder and independent Evaluator roles');
  const incident = readJson(incidentFile(root, incidentId));
  if (!incident || incident.questions?.length || !incident.uses?.length)
    throw new Error('Incident needs source context before repair');
  if (incident.phase === 'PR_OPEN') return incident;
  const taskId = incident.taskId ?? `HEAL-${incidentId.slice(2)}`;
  if (!incident.taskId) {
    const extension = config.healing?.testExtension ?? 'test.mjs';
    if (!/^[a-zA-Z0-9.]+$/.test(extension)) throw new Error('Invalid healing test extension');
    const testFile = `tests/protected/${incidentId}.${extension}`;
    addTasks(root, [
      {
        id: taskId,
        title: `Repair ${incident.source} incident ${incidentId}`,
        risk: 'high',
        uses: incident.uses,
        files_allowed: [...incident.files_allowed, testFile],
        acceptance: [
          incident.message,
          'Reproduction RED before repair, full regression GREEN, protected test unchanged',
        ],
        healing: { incidentId, testFile, frames: incident.frames },
      },
    ]);
    transition(root, taskId, 'PLANNED', { config });
    updateIncident(root, incidentId, { taskId });
  }
  try {
    const run = await runDag({ root, config, env, providers, onlyTaskId: taskId, maxParallel: 1 });
    const status = run.tasks[taskId];
    if (status !== 'AWAITING_HUMAN_APPROVAL')
      throw new Error(`Healing did not reach human review: ${status}: ${run.results[taskId]?.detail ?? ''}`);
    const task = getTask(root, taskId);
    const wt = loadActive(root, taskId);
    const oc = {
      root,
      config,
      env,
      runId: run.runId,
      specVersion: readJson(path.join(root, '.agent/harness.lock.json')).specVersion,
    };
    const repaired = await proveRepair(oc, task, wt);
    const evidence = await collectEvidence(oc, task, wt, selectProfile(task, config));
    if (evidence.acceptance && ['ENV', 'FAIL'].includes(evidence.acceptance.status))
      throw new Error('Healing acceptance evidence failed');
    if (evidence.mutation?.score !== null && evidence.mutation?.score < (config.quality?.mutationThreshold ?? 0))
      throw new Error('Healing mutation evidence failed');
    const stored = storeBundle(
      archiveContext(root, { vaultDir: locateVaultDir(root, env), config }),
      evidence.bundle,
      evidence.document,
    );
    const pr = await syncPullRequest({
      root,
      taskId,
      config,
      forge: forge ?? createGitHub(config.forge ?? {}, env),
      document: evidence.document,
      publish: true,
      open: true,
    });
    return updateIncident(root, incidentId, {
      phase: 'PR_OPEN',
      reproduction: repaired.reproduction,
      evidence: { digest: evidence.bundle.signature.digest, stored },
      pullRequest: pr,
    });
  } catch (error) {
    updateIncident(root, incidentId, { phase: 'FAILED', failure: String(error.message).slice(0, 2000) });
    throw error;
  }
}
