// RBAC & OIDC-ready JWT auth middleware (HS256 & EdDSA, zero external dependencies).
import crypto from 'node:crypto';
import { publicKeyOf } from '../evidence/keys.mjs';

export const ROLES = {
  admin: new Set(['read', 'approve', 'approve:security', 'webhook', 'worker', 'audit:export', 'admin']),
  'security-reviewer': new Set(['read', 'approve', 'approve:security', 'audit:export']),
  'tech-lead': new Set(['read', 'approve']),
  auditor: new Set(['read', 'audit:export']),
  operator: new Set(['read', 'worker', 'webhook']),
};

export function canPerform(role, permission) {
  return Boolean(ROLES[role]?.has(permission));
}

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (str) => Buffer.from(str, 'base64url');

export function signJwt(claims, { alg = 'HS256', secret, privateKey, keyId, expiresInSec = 3600 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { typ: 'JWT', alg, ...(keyId ? { kid: keyId } : {}) };
  const payload = { iat: now, exp: now + expiresInSec, ...claims };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  let sig;
  if (alg === 'HS256') {
    if (!secret) throw new Error('HS256 requires secret');
    sig = crypto.createHmac('sha256', secret).update(input).digest();
  } else if (alg === 'EdDSA') {
    if (!privateKey) throw new Error('EdDSA requires Ed25519 privateKey');
    sig = crypto.sign(null, Buffer.from(input), privateKey);
  } else {
    throw new Error(`Unsupported JWT alg: ${alg}`);
  }
  return `${input}.${b64u(sig)}`;
}

export function verifyJwt(token, { secret, publicKeys = {}, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  try {
    const parts = String(token ?? '').split('.');
    if (parts.length !== 3) return { ok: false, error: 'Malformed JWT' };
    const [headB64, payB64, sigB64] = parts;
    const header = JSON.parse(fromB64u(headB64).toString('utf8'));
    const payload = JSON.parse(fromB64u(payB64).toString('utf8'));
    const input = `${headB64}.${payB64}`;
    const sig = fromB64u(sigB64);

    if (header.alg === 'HS256') {
      if (!secret) return { ok: false, error: 'HS256 verifier not configured' };
      const expected = crypto.createHmac('sha256', secret).update(input).digest();
      if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) {
        return { ok: false, error: 'Invalid HS256 signature' };
      }
    } else if (header.alg === 'EdDSA') {
      const entry = header.kid ? publicKeys[header.kid] : Object.values(publicKeys)[0];
      if (!entry) return { ok: false, error: 'Unknown EdDSA key id' };
      if (!crypto.verify(null, Buffer.from(input), publicKeyOf(entry), sig)) {
        return { ok: false, error: 'Invalid EdDSA signature' };
      }
    } else {
      return { ok: false, error: `Unsupported alg: ${header.alg}` };
    }

    if (typeof payload.exp === 'number' && nowSec >= payload.exp) return { ok: false, error: 'JWT expired' };
    if (typeof payload.nbf === 'number' && nowSec < payload.nbf) return { ok: false, error: 'JWT not yet valid' };
    if (!payload.sub || !ROLES[payload.role]) return { ok: false, error: 'Invalid subject or RBAC role' };
    return { ok: true, user: { sub: payload.sub, role: payload.role, teams: payload.teams ?? [] }, payload };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export function authenticateRequest(req, { secret, publicKeys, requiredPermission } = {}) {
  const auth = String(req.headers?.authorization ?? '');
  if (!auth.startsWith('Bearer ')) return { ok: false, status: 401, error: 'Missing Bearer token' };
  const verified = verifyJwt(auth.slice(7).trim(), { secret, publicKeys });
  if (!verified.ok) return { ok: false, status: 401, error: verified.error };
  if (requiredPermission && !canPerform(verified.user.role, requiredPermission)) {
    return {
      ok: false,
      status: 403,
      error: `Role ${verified.user.role} lacks ${requiredPermission}`,
      user: verified.user,
    };
  }
  return { ok: true, status: 200, user: verified.user };
}
