// Direct `haness commit` gets the same attestation boundary as the DAG finalizer, including the live approval diff.
import { buildBundle, storeBundle, evidenceTrailer } from './bundle.mjs';
import { sealEvidence } from './seal.mjs';
import { approvalContext } from '../governance/context.mjs';
import { archiveContext } from '../archiver.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { readLock } from '../lock.mjs';
import { evidenceUsage } from './usage.mjs';

export function attestCommit({ root, stateRoot, task, config, env, runId }) {
  if (!config.evidence?.requireSigning && config.evidence?.algorithm !== 'ed25519') return null;
  const snapshot = approvalContext(stateRoot, task.id, { workRoot: root });
  const bundle = buildBundle({
    taskId: task.id,
    runId,
    specVersion: readLock(stateRoot)?.specVersion,
    profile: task.profile ?? 'standard',
    baseCommit: snapshot.baseCommit,
    diff: snapshot.diff,
    files: snapshot.files,
    gates: Object.entries(task.checks ?? {})
      .filter(([name]) => !['evaluator', 'risk'].includes(name))
      .map(([name, status]) => ({ name, status })),
    approvals: task.approvals ?? [],
    approval: task.approval,
    attempts: task.attempts,
    costEstimateUsd: evidenceUsage(stateRoot, task.id, config),
  });
  const document = sealEvidence(bundle, config, env);
  const stored = storeBundle(
    archiveContext(stateRoot, {
      vaultDir: locateVaultDir(stateRoot, env),
      config,
    }),
    bundle,
    document,
  );
  return { document, stored, trailers: { ...evidenceTrailer(bundle), 'Harness-Attestation': 'ed25519' } };
}
