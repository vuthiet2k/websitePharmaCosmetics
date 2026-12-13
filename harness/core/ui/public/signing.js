// Browser-only PKCS8 Ed25519 signing. Private key bytes are never sent to Mission Control.
const encode = (value) => new TextEncoder().encode(value);
const b64 = (bytes) => btoa(Array.from(bytes, (value) => String.fromCharCode(value)).join(''));

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export async function signApproval({ file, keyId, taskId, diffHash, approver, role, note, decision }) {
  if (!file || !keyId) throw new Error('Choose your local Ed25519 PKCS8 key and registered reviewer identity');
  const pem = await file.text();
  if (!pem.includes('-----BEGIN PRIVATE KEY-----')) throw new Error('Expected an unencrypted PKCS8 private key');
  const raw = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')), (s) => s.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', raw, 'Ed25519', false, ['sign']);
  const body = { taskId, approver, role: role || undefined, note, decision, diffHash, at: new Date().toISOString() };
  const type = 'application/vnd.haness.approval+json';
  const payload = encode(canonical(body));
  const prefix = encode(`DSSEv1 ${encode(type).length} ${type} ${payload.length} `);
  const pae = new Uint8Array(prefix.length + payload.length);
  pae.set(prefix);
  pae.set(payload, prefix.length);
  const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', key, pae));
  raw.fill(0);
  return { payloadType: type, payload: b64(payload), signatures: [{ keyid: keyId, sig: b64(sig) }] };
}
