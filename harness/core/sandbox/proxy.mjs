// Secret-less loopback proxy: authenticated session, pinned egress, host credentials, SSE streaming and audit.
import http from 'node:http';
import crypto from 'node:crypto';
import { appendAudit } from '../governance/audit.mjs';
import { egressDestination, forwardEgress } from './egress.mjs';
import { createAdmission } from './admission.mjs';
import { redact, forwardHeaders, publicHeaders, publicResponse, createStreamRedactor } from './proxy-headers.mjs';

export async function createHostProxy({ root, policy = {}, env = process.env, lookup } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  const ttlMs = policy.ttlMs ?? 900000;
  if (!Number.isFinite(ttlMs) || ttlMs < 1 || ttlMs > 3600000) throw new Error('Invalid proxy session lifetime');
  const expiresAt = Date.now() + ttlMs;
  const admission = createAdmission(policy);
  const active = new Set();
  let closed = false;
  const secrets = Object.values(policy.credentials ?? {})
    .map((entry) => env[entry.env])
    .filter((value) => typeof value === 'string' && value.length > 0);
  const audit = (event) =>
    appendAudit(root, event, { env, stream: 'sandbox-egress', maxEntries: policy.maxAuditEntries ?? 10000 });
  const dispatch = async ({ url, method = 'POST', headers = {}, body = Buffer.alloc(0), onHead, onChunk, signal }) => {
    const event = { type: 'sandbox-egress', method, allowed: false };
    const streamCtrl = new AbortController();
    const onParentAbort = () => streamCtrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    const expiryTimer = setTimeout(() => streamCtrl.abort(), Math.max(0, expiresAt - Date.now()));
    expiryTimer.unref?.();
    try {
      const provided = String(headers['x-haness-token'] ?? headers.authorization?.replace(/^Bearer /i, '') ?? '');
      const valid =
        provided.length === token.length && crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(token));
      if (closed || !valid || Date.now() >= expiresAt) throw new Error('EGRESS_SESSION_DENIED');
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new Error('EGRESS_METHOD_DENIED');
      const target = new URL(url, policy.targetBaseUrl);
      event.host = target.hostname;
      event.path = target.pathname;
      const destination = await egressDestination(target, policy, lookup);
      if (
        policy.allowPaths?.length &&
        !policy.allowPaths.some(
          (p) => p === target.pathname || (p.endsWith('/*') && target.pathname.startsWith(p.slice(0, -1))),
        )
      )
        throw new Error('EGRESS_PATH_DENIED');
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
      if (bytes.length > (policy.maxBodyBytes ?? 8 * 1024 * 1024)) throw new Error('EGRESS_BODY_TOO_LARGE');
      const forwarded = forwardHeaders(headers, policy.credentials?.[destination.hostname], env);
      const budget = admission.reserve();
      event.allowed = true;
      event.reservedCostUsd = budget.reservedCostUsd;
      audit({ ...event, stage: 'admitted' });
      const redactor = createStreamRedactor(secrets);
      let streamedHeaders = null;
      const response = await forwardEgress(
        destination,
        { method, headers: forwarded, body: bytes },
        {
          timeoutMs: policy.timeoutMs ?? 120000,
          maxBytes: policy.maxResponseBytes,
          active,
          signal: streamCtrl.signal,
          onHead: onHead
            ? async (head) => {
                streamedHeaders = publicHeaders(head.headers, secrets);
                await onHead({ status: head.status, headers: streamedHeaders });
              }
            : undefined,
          onChunk: onChunk
            ? async (chunk) => {
                if (closed || Date.now() >= expiresAt) throw new Error('EGRESS_SESSION_DENIED');
                const safe = redactor.push(chunk);
                if (safe.length) await onChunk(safe);
              }
            : undefined,
        },
      );
      if (response.streamed) {
        const tail = redactor.flush();
        if (tail.length) await onChunk(tail);
        audit({ ...event, stage: 'completed', status: response.status, streamed: true });
        return { status: response.status, headers: streamedHeaders ?? {}, streamed: true };
      }
      const out = publicResponse(response, secrets);
      audit({ ...event, stage: 'completed', status: response.status });
      return out;
    } catch (error) {
      const reason = redact(error.message, secrets).toString('utf8').slice(0, 200);
      audit({ ...event, stage: 'blocked-or-failed', reason });
      return {
        status: reason.includes('SESSION') ? 401 : 403,
        headers: { 'content-type': 'application/json' },
        body: Buffer.from(JSON.stringify({ error: reason })),
        error: reason,
      };
    } finally {
      clearTimeout(expiryTimer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  };
  const server = http.createServer(async (request, response) => {
    let headSent = false;
    const reqCtrl = new AbortController();
    response.on('close', () => {
      if (!response.writableEnded) reqCtrl.abort();
    });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > (policy.maxBodyBytes ?? 8 * 1024 * 1024)) throw new Error('EGRESS_BODY_TOO_LARGE');
        chunks.push(chunk);
      }
      const out = await dispatch({
        url: request.url,
        method: request.method,
        headers: request.headers,
        body: Buffer.concat(chunks),
        signal: reqCtrl.signal,
        onHead: ({ status, headers }) => {
          headSent = true;
          response.writeHead(status, headers);
        },
        onChunk: (chunk) => {
          if (!response.destroyed) response.write(chunk);
        },
      });
      if (out.streamed) {
        if (!response.writableEnded) response.end();
      } else if (headSent) {
        response.destroy();
      } else {
        response.writeHead(out.status, { ...out.headers, 'content-length': out.body.length });
        response.end(out.body);
      }
    } catch (error) {
      try {
        audit({ type: 'sandbox-egress', stage: 'rejected-http', reason: redact(error.message, secrets).toString() });
      } catch {
        // Failed audit storage forbids forwarding and returns a fixed error to the sandbox.
      }
      if (headSent) response.destroy();
      else {
        response.writeHead(503, { 'content-type': 'application/json' });
        response.end('{"error":"EGRESS_PROXY_UNAVAILABLE"}');
      }
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    token,
    expiresAt,
    dispatch,
    status: () => ({ ...admission.status(), expiresAt, closed }),
    async close() {
      closed = true;
      for (const req of active) req.destroy(new Error('EGRESS_SESSION_CLOSED'));
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
