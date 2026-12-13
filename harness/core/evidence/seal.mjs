// The controller signs after all evidence collection, and verifies against the configured organization trust store.
import { attestEvidence, verifyEvidence } from './attest.mjs';
import { loadSigningKey } from './keys.mjs';

export function sealEvidence(bundle, config, env = process.env) {
  const policy = config.evidence ?? {};
  if (policy.algorithm !== 'ed25519' && !policy.requireSigning) return bundle;
  if (!policy.publicKeys || Object.keys(policy.publicKeys).length === 0) {
    throw new Error('Provision the organization public trust store before signing evidence');
  }
  const signer = loadSigningKey({ env: { ...process.env, ...env }, keyId: policy.signingKeyId });
  const envelope = attestEvidence(bundle, signer);
  const verified = verifyEvidence(envelope, policy.publicKeys, { requireEd25519: true });
  if (!verified.ok) throw new Error(`Attestation key is not trusted: ${verified.error ?? 'verification failed'}`);
  return envelope;
}
