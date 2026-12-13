// Ed25519 key lifecycle management: generation, rotation, revocation, and validity windows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { nowIso } from '../util/fsx.mjs';

export function normalizeKeyEntry(entry) {
  if (typeof entry === 'string') {
    return {
      publicKey: entry,
      status: 'active',
      validFrom: null,
      expiresAt: null,
      revokedAt: null,
      revokedReason: null,
    };
  }
  if (entry && typeof entry === 'object' && typeof entry.publicKey === 'string') {
    return {
      publicKey: entry.publicKey,
      status: entry.status ?? 'active',
      validFrom: entry.validFrom ?? null,
      expiresAt: entry.expiresAt ?? null,
      revokedAt: entry.revokedAt ?? null,
      revokedReason: entry.revokedReason ?? null,
    };
  }
  return null;
}

export function publicKeyOf(key) {
  const material = key && typeof key === 'object' && typeof key.publicKey === 'string' ? key.publicKey : key;
  const result = material?.type === 'public' ? material : crypto.createPublicKey(material);
  if (result.asymmetricKeyType !== 'ed25519') throw new HarnessError('KEY_ALGORITHM', 'Ed25519 key required');
  return result;
}

export function keyIdOf(key) {
  const der = exportKey(publicKeyOf(key), 'spki', 'der');
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
}

function exportKey(key, type, format = 'pem') {
  return key.export({ type, format });
}

function checkedId(id) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id ?? '')) throw new HarnessError('KEY_ID', 'Invalid signing key ID');
  return id;
}

export function keyDirectory(env = process.env) {
  return env.HANESS_KEY_DIR ?? path.join(os.homedir(), '.haness', 'keys');
}

export function checkKeyValidity(entry, signedAtIso) {
  const norm = normalizeKeyEntry(entry);
  if (!norm) return { ok: false, error: 'Invalid public key entry' };
  const signedMs = signedAtIso ? Date.parse(signedAtIso) : Date.now();
  if (Number.isNaN(signedMs)) return { ok: false, error: 'Invalid signing timestamp' };
  if (norm.validFrom) {
    const fromMs = Date.parse(norm.validFrom);
    if (Number.isNaN(fromMs) || signedMs < fromMs) return { ok: false, error: 'Signing key not yet valid' };
  }
  if (norm.expiresAt) {
    const expMs = Date.parse(norm.expiresAt);
    if (Number.isNaN(expMs) || signedMs > expMs) return { ok: false, error: 'Signing key expired at signing time' };
  }
  if (norm.revokedAt) {
    const revMs = Date.parse(norm.revokedAt);
    if (Number.isNaN(revMs) || signedMs >= revMs) {
      return { ok: false, error: `Signing key revoked at ${norm.revokedAt}` };
    }
    return { ok: true, historical: true, status: 'revoked', publicKey: norm.publicKey };
  }
  if (norm.status === 'revoked') return { ok: false, error: 'Signing key is revoked' };
  return { ok: true, historical: norm.status === 'retired', status: norm.status, publicKey: norm.publicKey };
}

export function canSignWithKey(entry, nowStr = nowIso()) {
  const norm = normalizeKeyEntry(entry);
  if (!norm) return { ok: false, error: 'Invalid key metadata' };
  if (norm.status !== 'active' || norm.revokedAt) return { ok: false, error: `Key status is ${norm.status}` };
  return checkKeyValidity(norm, nowStr);
}

export function generateSigningKey({ keyId, env = process.env, directory = keyDirectory(env) } = {}) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const id = checkedId(keyId ?? keyIdOf(pair.publicKey));
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const privatePath = path.join(directory, `${id}.pem`);
  const privatePem = exportKey(pair.privateKey, 'pkcs8');
  fs.writeFileSync(privatePath, privatePem, { flag: 'wx', mode: 0o600 });
  return { keyId: id, publicKey: exportKey(pair.publicKey, 'spki'), privatePath };
}

export function rotateSigningKey({ trustStore = {}, keyId, expiresDays, env = process.env, directory } = {}) {
  const created = generateSigningKey({ keyId, env, directory });
  const now = nowIso();
  const updated = {};
  const retiredKeys = [];
  for (const [id, raw] of Object.entries(trustStore)) {
    const norm = normalizeKeyEntry(raw);
    if (!norm) continue;
    if (norm.status === 'active') {
      updated[id] = { ...norm, status: 'retired' };
      retiredKeys.push(id);
    } else {
      updated[id] = norm;
    }
  }
  const expiresAt =
    expiresDays && Number.isFinite(Number(expiresDays)) && Number(expiresDays) > 0
      ? new Date(Date.now() + Number(expiresDays) * 86400000).toISOString()
      : null;
  updated[created.keyId] = {
    publicKey: created.publicKey,
    status: 'active',
    validFrom: now,
    ...(expiresAt ? { expiresAt } : {}),
  };
  return { ...created, validFrom: now, expiresAt, retiredKeys, trustStore: updated };
}

export function revokeSigningKey({ trustStore = {}, keyId, reason, revokedAt } = {}) {
  if (!keyId || !trustStore[keyId]) throw new HarnessError('KEY_UNKNOWN', `Key ${keyId} not found in trust store`);
  if (!reason || !String(reason).trim()) throw new HarnessError('REVOKE_REASON', 'Revocation reason is required');
  const norm = normalizeKeyEntry(trustStore[keyId]);
  const at = revokedAt ?? nowIso();
  const updated = {
    ...trustStore,
    [keyId]: { ...norm, status: 'revoked', revokedAt: at, revokedReason: String(reason).trim() },
  };
  return { keyId, revokedAt: at, reason: String(reason).trim(), trustStore: updated };
}

export function listKeys(trustStore = {}, activeSigningKeyId = null) {
  return Object.entries(trustStore).map(([keyId, raw]) => {
    const norm = normalizeKeyEntry(raw);
    return {
      keyId,
      active: keyId === activeSigningKeyId,
      status: norm?.status ?? 'unknown',
      validFrom: norm?.validFrom ?? null,
      expiresAt: norm?.expiresAt ?? null,
      revokedAt: norm?.revokedAt ?? null,
      revokedReason: norm?.revokedReason ?? null,
    };
  });
}

export function loadSigningKey({
  keyId,
  env = process.env,
  directory = keyDirectory(env),
  privateKey,
  trustStore,
} = {}) {
  let value = privateKey ?? env.HANESS_SIGNING_KEY;
  if (!value) {
    if (!keyId) throw new HarnessError('SIGNING_KEY_MISSING', 'Configure a host signing key', { exit: EXIT.ENV });
    try {
      value = fs.readFileSync(path.join(directory, `${checkedId(keyId)}.pem`), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new HarnessError('SIGNING_KEY_MISSING', `Signing key ${keyId} is not provisioned`, { exit: EXIT.ENV });
    }
  }
  if (typeof value === 'string' && !value.includes('-----BEGIN')) value = fs.readFileSync(value, 'utf8');
  const key = value?.type === 'private' ? value : crypto.createPrivateKey(value);
  if (key.asymmetricKeyType !== 'ed25519') throw new HarnessError('KEY_ALGORITHM', 'Ed25519 private key required');
  const resolvedId = keyId ?? keyIdOf(key);
  if (trustStore?.[resolvedId]) {
    const check = canSignWithKey(trustStore[resolvedId]);
    if (!check.ok) throw new HarnessError('KEY_NOT_ACTIVE', `Cannot sign with key ${resolvedId}: ${check.error}`);
  }
  return { privateKey: key, keyId: resolvedId };
}
