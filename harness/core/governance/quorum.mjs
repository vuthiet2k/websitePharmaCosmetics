// Recompute on every approval/commit/CI check. A changed diff never inherits old reviewer signatures.
import { canonical } from '../evidence/bundle.mjs';
import { verifyEnvelope } from '../evidence/attest.mjs';
import { keyIdOf } from '../evidence/keys.mjs';
import { identity } from './codeowners.mjs';
import { approvalRequirements, reviewerOf } from './policy.mjs';

export const APPROVAL_PAYLOAD = 'application/vnd.haness.approval+json';

export function verifyApprovalIdentity(record, config) {
  const actor = identity(record?.approver);
  if (!actor) return false;
  const reviewer = reviewerOf(config, actor);
  const registry = config.governance?.reviewers ?? {};
  if (Object.keys(registry).length && !reviewer) return false;
  if (record.role && !(reviewer?.teams ?? []).map(identity).includes(identity(record.role))) return false;
  if (config.governance?.requireSignatures || record.signature) {
    const keyId = reviewer?.keyId;
    const publicKey = config.evidence?.publicKeys?.[keyId];
    if (!keyId || !publicKey || !record.signature) return false;
    const signed = verifyEnvelope(record.signature, { [keyId]: publicKey }, APPROVAL_PAYLOAD);
    const { signature, ...body } = record;
    if (!signed.ok || canonical(signed.value) !== canonical(body)) return false;
  }
  return true;
}

export function validApproval(record, config, diffHash, taskId) {
  if (record?.decision !== 'approve' || record.invalidatedAt || record.diffHash !== diffHash) return false;
  if (taskId && record.taskId !== taskId) return false;
  return verifyApprovalIdentity(record, config);
}

export function quorumStatus({ root, task, files, diffHash, config, trustedOwners }) {
  const policy = approvalRequirements(root, files, config, task, trustedOwners);
  const seen = new Set();
  const signingKeys = new Set();
  const accepted = [];
  const rejected = [];
  for (const record of task.approvals ?? []) {
    const actor = identity(record?.approver);
    const team = identity(record?.role);
    const eligible = !policy.requiredTeams.length || policy.requiredTeams.includes(team);
    if (!eligible || seen.has(actor) || !validApproval(record, config, diffHash, task.id)) {
      rejected.push(record?.approver ?? 'unknown');
      continue;
    }
    const key = reviewerOf(config, actor)?.keyId;
    const fingerprint = config.governance?.requireSignatures ? keyIdOf(config.evidence.publicKeys[key]) : null;
    if (fingerprint && signingKeys.has(fingerprint)) {
      rejected.push(record.approver);
      continue;
    }
    accepted.push(record);
    seen.add(actor);
    if (fingerprint) signingKeys.add(fingerprint);
  }
  const coveredTeams = new Set(accepted.map((record) => identity(record.role)));
  const missingTeams = policy.requiredTeams.filter((team) => !coveredTeams.has(team));
  const missingOwners = policy.owners.filter(
    (owner) => !accepted.some((record) => identity(record.approver) === owner || identity(record.role) === owner),
  );
  return {
    ...policy,
    diffHash,
    count: accepted.length,
    accepted,
    rejected,
    missingTeams,
    missingOwners,
    ok: accepted.length >= policy.minApprovals && !missingTeams.length && !missingOwners.length,
  };
}
