// Remote HTTP Worker Driver & standalone worker HTTP server with bearer auth, heartbeat, and safe retry (ADR-0022).
import http from 'node:http';
import crypto from 'node:crypto';
import { normalizeJob, assertWorkerDriver } from './interface.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createRemoteHttpWorker({
  urls,
  url,
  token,
  maxRetries = 2,
  retryDelayMs = 40,
  timeoutMs = 30000,
  store = null,
} = {}) {
  const endpoints = (urls?.length ? urls : [url]).filter(Boolean);
  if (!endpoints.length) throw new Error('Remote worker requires at least one url');
  const jobs = new Map();
  let cursor = 0;

  const requestJson = async (base, pathname, { method = 'GET', body } = {}) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await fetch(`${base}${pathname}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP_${res.status}: ${text.slice(0, 120)}`);
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  };

  return assertWorkerDriver({
    name: 'remote-http',
    async submit(rawJob) {
      const job = normalizeJob(rawJob);
      const retries = Math.max(maxRetries, job.maxRetries);
      let lastError = null;
      for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
        const endpoint = endpoints[cursor % endpoints.length];
        cursor += 1;
        store?.upsertJob({ ...job, status: 'RUNNING', workerId: endpoint, attempts: attempt });
        try {
          const out = await requestJson(endpoint, '/jobs', { method: 'POST', body: job });
          const rec = {
            ...job,
            status: 'COMPLETED',
            workerId: endpoint,
            attempts: attempt,
            result: out.result,
            error: null,
          };
          jobs.set(job.id, rec);
          store?.upsertJob(rec);
          return rec;
        } catch (error) {
          lastError = error.message;
          if (attempt <= retries) await sleep(retryDelayMs * attempt);
        }
      }
      const failed = { ...job, status: 'FAILED', workerId: endpoints[0], attempts: retries + 1, error: lastError };
      jobs.set(job.id, failed);
      store?.upsertJob(failed);
      throw new Error(`Remote worker failed after ${retries + 1} attempts: ${lastError}`);
    },
    async status(jobId) {
      return jobs.get(jobId) ?? store?.getJob(jobId) ?? null;
    },
    async heartbeat() {
      const results = [];
      for (const endpoint of endpoints) {
        try {
          const h = await requestJson(endpoint, '/health');
          results.push({ url: endpoint, ok: Boolean(h.ok), workerId: h.workerId });
        } catch (error) {
          results.push({ url: endpoint, ok: false, error: error.message });
        }
      }
      return { ok: results.some((r) => r.ok), workers: results, at: new Date().toISOString() };
    },
    async close() {},
  });
}

export async function createHttpWorkerServer({ token, handlers = {}, host = '127.0.0.1', port = 0, workerId } = {}) {
  const id = workerId ?? `worker-${crypto.randomUUID().slice(0, 8)}`;
  const checkAuth = (req) => {
    const provided = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const a = Buffer.from(provided);
    const b = Buffer.from(String(token ?? ''));
    return a.length === b.length && b.length > 0 && crypto.timingSafeEqual(a, b);
  };
  const server = http.createServer(async (req, res) => {
    if (!checkAuth(req)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end('{"error":"UNAUTHORIZED"}');
    }
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, workerId: id }));
    }
    if (req.method === 'POST' && req.url === '/jobs') {
      try {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const job = normalizeJob(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        const handler = handlers[job.kind];
        if (!handler) throw new Error(`No handler for ${job.kind}`);
        const result = await handler(job.payload, { jobId: job.id, workerId: id });
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, jobId: job.id, workerId: id, result }));
      } catch (error) {
        res.writeHead(500, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: error.message }));
      }
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end('{"error":"NOT_FOUND"}');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  return {
    id,
    url: `http://${host}:${server.address().port}`,
    port: server.address().port,
    close: () => {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
