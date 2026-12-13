// CLI signs locally; browser/API callers may submit an envelope without sharing their private key with the host.
import os from 'node:os';
import { HarnessError } from '../util/cli.mjs';
import { nowIso } from '../util/fsx.mjs';
import { signEnvelope, verifyEnvelope } from '../evidence/attest.mjs';
import { loadSigningKey } from '../evidence/keys.mjs';
import { reviewerOf } from './policy.mjs';
import { APPROVAL_PAYLOAD, verifyApprovalIdentity } from './quorum.mjs';

export function makeApprovalRecord(taskId, diffHash, config, options) {
  const env = options.env ?? process.env;
  const approver = options.by ?? options.approver ?? env.USERNAME ?? env.USER ?? os.userInfo().username;
  if (typeof approver !== 'string' || !approver.trim() || approver.length > 128 || /[\r\n]/.test(approver)) {
    throw new HarnessError('REVIEWER_ID', 'A bounded reviewer identity is required');
  }
  if (options.note && String(options.note).length > 8192) throw new HarnessError('APPROVAL_NOTE', 'Note too long');
  const reviewer = reviewerOf(config, approver);
  let at = nowIso();
  if (options.signature) {
    const keyId = reviewer?.keyId;
    const proof = verifyEnvelope(
      options.signature,
      { [keyId]: config.evidence?.publicKeys?.[keyId] },
      APPROVAL_PAYLOAD,
    );
    if (!proof.ok) throw new HarnessError('APPROVAL_SIGNATURE', 'Invalid reviewer signature');
    const issued = Date.parse(proof.value?.at);
    if (!Number.isFinite(issued) || issued > Date.now() + 60000 || issued < Date.now() - 600000) {
      throw new HarnessError('APPROVAL_EXPIRED', 'Submitted approval must be signed within ten minutes');
    }
    at = proof.value.at;
  }
  const body = {
    taskId,
    approver,
    at,
    decision: options.decision ?? 'approve',
    note: options.note,
    diffHash,
    ...(options.role ? { role: options.role } : {}),
  };
  let signature = options.signature;
  if (!signature && (config.governance?.requireSignatures || options.privateKey)) {
    const signer = loadSigningKey({
      env,
      privateKey: options.privateKey,
      keyId: reviewer?.keyId ?? config.evidence?.signingKeyId,
    });
    signature = signEnvelope(APPROVAL_PAYLOAD, body, signer);
  }
  const record = { ...body, ...(signature ? { signature } : {}) };
  if (!verifyApprovalIdentity(record, config)) {
    throw new HarnessError('APPROVAL_IDENTITY', 'Reviewer, team membership or signature is not trusted');
  }
  return record;
}
