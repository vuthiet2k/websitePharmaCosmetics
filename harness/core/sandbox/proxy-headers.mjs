// Credential injection and response filtering remain on the host side of the sandbox boundary.
import { validateHeaderName, validateHeaderValue } from 'node:http';

const HIDDEN = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-haness-token)$/i;
const HOP = /^(connection|proxy-connection|keep-alive|transfer-encoding|upgrade|content-length|host)$/i;

export function redact(value, secrets) {
  let output = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
  for (const secret of secrets.filter(Boolean)) {
    const find = Buffer.from(secret);
    const chunks = [];
    let start = 0;
    let index;
    while ((index = output.indexOf(find, start)) >= 0) {
      chunks.push(output.subarray(start, index), Buffer.from('[REDACTED]'));
      start = index + find.length;
    }
    chunks.push(output.subarray(start));
    output = Buffer.concat(chunks);
  }
  return output;
}

export function isEventStream(headers = {}) {
  const ct = String(headers['content-type'] ?? headers['Content-Type'] ?? '').toLowerCase();
  return ct.includes('text/event-stream');
}

export function createStreamRedactor(secrets = []) {
  const list = secrets.filter((s) => typeof s === 'string' && s.length > 0);
  const hold = list.reduce((max, s) => Math.max(max, Buffer.byteLength(s) - 1), 0);
  let tail = Buffer.alloc(0);
  return {
    push(chunk) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (!hold) return buf;
      const combined = tail.length ? Buffer.concat([tail, buf]) : buf;
      const safe = redact(combined, list);
      if (safe.length <= hold) {
        tail = safe;
        return Buffer.alloc(0);
      }
      const emit = safe.subarray(0, safe.length - hold);
      tail = safe.subarray(safe.length - hold);
      return emit;
    },
    flush() {
      if (!tail.length) return Buffer.alloc(0);
      const out = redact(tail, list);
      tail = Buffer.alloc(0);
      return out;
    },
  };
}

export function forwardHeaders(headers, credential, env) {
  const output = {};
  const connectionHeaders = String(headers.connection ?? '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim());
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (!HIDDEN.test(lower) && !HOP.test(lower) && !connectionHeaders.includes(lower)) output[lower] = value;
  }
  output['accept-encoding'] = 'identity';
  if (credential) {
    const secret = env[credential.env];
    if (!secret) throw new Error('EGRESS_CREDENTIAL_MISSING');
    const name = (credential.header ?? 'authorization').toLowerCase();
    const value = `${credential.prefix ?? ''}${secret}`;
    validateHeaderName(name);
    validateHeaderValue(name, value);
    output[name] = value;
  }
  return output;
}

export function publicHeaders(rawHeaders = {}, secrets = []) {
  const encoding = rawHeaders['content-encoding'];
  if (encoding && encoding !== 'identity') throw new Error('EGRESS_COMPRESSED_RESPONSE_DENIED');
  const headers = {};
  const connectionHeaders = String(rawHeaders.connection ?? '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim());
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (HIDDEN.test(key) || HOP.test(key) || connectionHeaders.includes(key.toLowerCase())) continue;
    headers[key.toLowerCase()] = redact(Array.isArray(value) ? value.join(', ') : value, secrets).toString('utf8');
  }
  return headers;
}

export function publicResponse(response, secrets) {
  return { ...response, headers: publicHeaders(response.headers, secrets), body: redact(response.body, secrets) };
}
