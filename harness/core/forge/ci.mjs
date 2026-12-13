// CI loads policy/CODEOWNERS from an explicit trusted base, never from the proposed branch's edited configuration.
import crypto from 'node:crypto';
import path from 'node:path';
import { readJson, newRunId } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { loadProtocol, validateDoc } from '../schema/index.mjs';
import { changedFiles, diffPatch, fileAtBase, git } from '../verify/git.mjs';
import { evidenceDiff } from '../governance/context.mjs';
import { parseCodeowners } from '../governance/codeowners.mjs';
import { quorumStatus } from '../governance/quorum.mjs';
import { verifyEvidence } from '../evidence/attest.mjs';
import { evaluateRisk } from '../risk-gate.mjs';
import { run as content } from '../verify/gates/content.mjs';
import { run as architecture } from '../verify/gates/architecture.mjs';
import { run as duplicate } from '../verify/gates/duplicate.mjs';
import { run as security } from '../verify/gates/security.mjs';

function basePolicy(root, base) {
  if (!/^[a-f0-9]{40,64}$/.test(base ?? '')) throw new Error('CI requires the trusted base commit SHA');
  git(root, ['cat-file', '-e', `${base}^{commit}`]);
  const policy = JSON.parse(fileAtBase(root, base, 'harness.config.json'));
  if (!policy) throw new Error('No trusted base policy');
  const candidates = policy.governance?.codeowners
    ? [policy.governance.codeowners]
    : ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];
  let owners = [];
  for (const file of candidates) {
    const text = fileAtBase(root, base, file);
    if (text !== null) {
      owners = parseCodeowners(text);
      break;
    }
  }
  return { policy, owners };
}

export async function ciVerify({ root, brainRoot, baseCommit, document, publicKeys, env = {} }) {
  const { policy, owners } = basePolicy(root, baseCommit);
  const protocol = loadProtocol(brainRoot);
  const errors = validateDoc(protocol, 'harness-config.schema.json', policy);
  errors.push(...validateDoc(protocol, 'evidence-bundle.schema.json', document));
  const diff = evidenceDiff(diffPatch(root, baseCommit));
  const diffHash = `sha256:${crypto.createHash('sha256').update(diff).digest('hex')}`;
  const trust = publicKeys ?? policy.evidence?.publicKeys;
  const checked = verifyEvidence(document, trust, { expectedDiffHash: diffHash, requireEd25519: true });
  if (!checked.ok) errors.push(`Ed25519 evidence: ${checked.error ?? 'signature/diff mismatch'}`);
  const bundle = checked.bundle;
  const changed = changedFiles(root, baseCommit).filter((f) => !f.path.startsWith('.agent/'));
  if (bundle) {
    errors.push(...validateDoc(protocol, 'evidence-bundle.schema.json', bundle));
    if (bundle.baseCommit !== baseCommit) errors.push('Evidence base does not match trusted CI base');
    if (JSON.stringify([...bundle.files].sort()) !== JSON.stringify(changed.map((f) => f.path).sort()))
      errors.push('Evidence file list does not match actual diff');
    if (bundle.gateResults.some((gate) => !['PASS', 'SKIP'].includes(gate.status)))
      errors.push('Evidence has failed gates');
  }
  const changedPaths = changed.map((f) => f.path);
  const riskEval = bundle
    ? evaluateRisk({ id: bundle.taskId, risk: bundle.risk ?? 'normal' }, changedPaths, policy)
    : null;
  const inferredRisk =
    bundle?.risk === 'high' || riskEval?.status === 'AWAITING_HUMAN_APPROVAL' ? 'high' : (bundle?.risk ?? 'normal');
  const quorum = bundle
    ? quorumStatus({
        root,
        config: { ...policy, evidence: { ...policy.evidence, publicKeys: trust } },
        task: { id: bundle.taskId, risk: inferredRisk, approvals: bundle.approvals ?? [] },
        files: changedPaths,
        diffHash,
        trustedOwners: owners,
      })
    : null;
  if (!quorum?.ok) errors.push('Approval quorum is incomplete or invalid');
  const featureList = readJson(path.join(root, '.agent/feature_list.json'), null);
  if (featureList) errors.push(...validateDoc(protocol, 'feature-list.schema.json', featureList));
  const ctx = {
    root,
    config: policy,
    env,
    runId: newRunId('CI'),
    mode: 'full',
    git: true,
    baseCommit,
    task: null,
    changed,
    builderChanged: changed,
    paths: projectPaths(root),
    extra: { securityAll: true },
  };
  const gates = [];
  for (const [name, run] of Object.entries({ content, architecture, duplicate, security })) {
    try {
      gates.push({ name, ...(await run(ctx)) });
    } catch (error) {
      gates.push({ name, status: 'FAIL', details: error.message });
    }
  }
  return {
    ok: !errors.length && gates.every((g) => ['PASS', 'SKIP'].includes(g.status)),
    errors,
    gates,
    quorum,
    risk: inferredRisk,
    riskReasons: riskEval?.reasons ?? [],
    attestation: { ok: checked.ok, algorithm: checked.algorithm, keyId: checked.keyId },
    diffHash,
  };
}
