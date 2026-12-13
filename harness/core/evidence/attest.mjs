// DSSE v1 PAE signs the exact payload bytes; in-toto binds the task and diff digest to the legacy bundle.
import crypto from 'node:crypto';
import { canonical, verifyBundle } from './bundle.mjs';
import { publicKeyOf, keyIdOf, checkKeyValidity } from './keys.mjs';

export const PAYLOAD_TYPE = 'application/vnd.in-toto+json';
export const PREDICATE_TYPE = 'https://haness.dev/attestation/evidence/v1';
const STATEMENT_TYPE = 'https://in-toto.io/Statement/v1';

export function pae(payloadType, payload) {
  const type = Buffer.from(payloadType, 'utf8');
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  return Buffer.concat([Buffer.from(`DSSEv1 ${type.length} `), type, Buffer.from(` ${bytes.length} `), bytes]);
}

function decode(value, limit) {
  if (typeof value !== 'string' || !value.length || value.length > limit) throw new Error('Invalid base64 size');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw new Error('Noncanonical base64');
  return bytes;
}

export function signEnvelope(payloadType, value, { privateKey, keyId = keyIdOf(privateKey) }) {
  publicKeyOf(privateKey);
  const bytes = Buffer.from(canonical(value), 'utf8');
  const sig = crypto.sign(null, pae(payloadType, bytes), privateKey).toString('base64');
  return { payloadType, payload: bytes.toString('base64'), signatures: [{ keyid: keyId, sig }] };
}

export function verifyEnvelope(envelope, publicKeys, payloadType = PAYLOAD_TYPE, options = {}) {
  try {
    if (envelope?.payloadType !== payloadType || !Array.isArray(envelope.signatures)) {
      throw new Error('Invalid DSSE envelope or payloadType');
    }
    const payload = decode(envelope.payload, 24 * 1024 * 1024);
    const signed = pae(payloadType, payload);
    let verifiedKey = null;
    let verifiedEntry = null;
    for (const signature of envelope.signatures) {
      const trusted = publicKeys?.[signature.keyid];
      if (!trusted) continue;
      const sig = decode(signature.sig, 1024);
      if (sig.length === 64 && crypto.verify(null, signed, publicKeyOf(trusted), sig)) {
        verifiedKey = signature.keyid;
        verifiedEntry = trusted;
        break;
      }
    }
    if (!verifiedKey) throw new Error('No valid trusted Ed25519 signature');
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
    if (canonical(value) !== payload.toString('utf8')) throw new Error('Noncanonical JSON payload');
    const signedAt = options.signedAt ?? value?.signedAt ?? value?.predicate?.createdAt ?? value?.at ?? null;
    const validity = checkKeyValidity(verifiedEntry, signedAt);
    if (!validity.ok) throw new Error(validity.error);
    return {
      ok: true,
      keyId: verifiedKey,
      value,
      keyStatus: validity.status,
      historicalKey: validity.historical,
    };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export function attestEvidence(bundle, signer) {
  if (!verifyBundle(bundle) || !/^sha256:[a-f0-9]{64}$/.test(bundle.diffHash)) {
    throw new Error('Cannot attest invalid evidence bundle');
  }
  return signEnvelope(
    PAYLOAD_TYPE,
    {
      _type: STATEMENT_TYPE,
      subject: [{ name: bundle.taskId, digest: { sha256: bundle.diffHash.slice(7) } }],
      predicateType: PREDICATE_TYPE,
      predicate: bundle,
    },
    signer,
  );
}

export function verifyEvidence(document, publicKeys = {}, { expectedDiffHash, requireEd25519 = false, signedAt } = {}) {
  if (!document?.payloadType) {
    const ok =
      !requireEd25519 && verifyBundle(document) && (!expectedDiffHash || document.diffHash === expectedDiffHash);
    return { ok: Boolean(ok), algorithm: 'sha256', bundle: ok ? document : null };
  }
  const verified = verifyEnvelope(document, publicKeys, PAYLOAD_TYPE, { signedAt });
  if (!verified.ok) return { ...verified, algorithm: 'ed25519' };
  const statement = verified.value;
  const bundle = statement?.predicate;
  const subject = statement?.subject;
  const ok =
    statement?._type === STATEMENT_TYPE &&
    statement.predicateType === PREDICATE_TYPE &&
    verifyBundle(bundle) &&
    Array.isArray(subject) &&
    subject.length === 1 &&
    subject[0]?.name === bundle.taskId &&
    `sha256:${subject[0]?.digest?.sha256}` === bundle.diffHash &&
    (!expectedDiffHash || bundle.diffHash === expectedDiffHash);
  return {
    ok: Boolean(ok),
    algorithm: 'ed25519',
    keyId: verified.keyId,
    keyStatus: verified.keyStatus,
    historicalKey: verified.historicalKey,
    bundle: ok ? bundle : null,
    error: ok ? undefined : 'Invalid in-toto evidence binding',
  };
}
