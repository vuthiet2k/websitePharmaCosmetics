// Persistent Enterprise Control Plane HTTP server (`haness ui --server`, ADR-0022).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exists } from '../util/fsx.mjs';
import { loadConfig } from '../config.mjs';
import { loadFeatureList } from '../state.mjs';
import { ingestIncident } from '../healing/ingest.mjs';
import { openControlStore } from './store.mjs';
import { authenticateRequest } from './auth.mjs';
import { handleGitHubWebhook, handleSentryWebhook } from './webhooks.mjs';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ui/public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function send(res, status, body, type = 'application/json') {
  const raw = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'content-type': `${type}; charset=utf-8`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; style-src 'self'; img-src 'self' data:",
  });
  res.end(raw);
}

function serveUi(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return send(res, 404, { error: 'NOT_FOUND' });
  }
  const body =
    rel === 'index.html' ? fs.readFileSync(file, 'utf8').replace('{{TOKEN}}', '') : fs.readFileSync(file, 'utf8');
  return send(res, 200, body, TYPES[path.extname(file)] ?? 'text/plain');
}

async function readBody(req, maxBytes = 4 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) throw new Error('BODY_TOO_LARGE');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function requiresSecurityApproval(root, store, taskId) {
  const stored = store.listTasks().find((t) => t.id === taskId);
  if (stored && (['high', 'security'].includes(stored.risk) || stored.healing)) return true;
  if (root && exists(path.join(root, '.agent', 'feature_list.json'))) {
    const task = loadFeatureList(root).tasks.find((t) => t.id === taskId);
    if (task && (['high', 'security'].includes(task.risk) || task.healing)) return true;
  }
  return false;
}

export async function startControlPlane({
  root,
  host = '127.0.0.1',
  port = 0,
  dbPath = path.join(root, '.agent', 'state', 'control-plane.sqlite'),
  jwtSecret,
  publicKeys = {},
  githubSecret,
  sentrySecret,
  env = process.env,
  onRework,
  onHeal,
} = {}) {
  const store = openControlStore(dbPath);
  const authOpts = { secret: jwtSecret, publicKeys };
  const reworkHandler =
    onRework ??
    (async (info) => {
      store.upsertJob({
        id: `REWORK-PR${info.prNumber ?? '0'}-${info.deliveryId.slice(0, 8)}`,
        kind: 'dag-task',
        status: 'QUEUED',
        payload: { action: 'pr-rework', ...info },
      });
    });
  const healHandler =
    onHeal ??
    (async ({ payload, job }) => {
      if (!root || !exists(path.join(root, 'harness.config.json'))) return;
      try {
        const incident = await ingestIncident(root, payload, loadConfig(root), { env });
        store.upsertJob({ ...job, status: 'QUEUED', payload: { ...job.payload, incidentId: incident.id } });
      } catch (err) {
        store.upsertJob({ ...job, status: 'FAILED', error: err.message });
      }
    });

  const server = http.createServer(async (req, res) => {
    try {
      const p = new URL(req.url, `http://${host}`).pathname;
      if (req.method === 'GET' && p === '/health') {
        const audit = store.verifyAuditChain();
        return send(res, 200, { ok: true, mode: 'server', auditOk: audit.ok, auditEntries: audit.count });
      }
      if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/webhooks/')) {
        return serveUi(res, p);
      }
      if (req.method === 'POST' && p === '/webhooks/github') {
        const out = await handleGitHubWebhook({
          rawBody: await readBody(req),
          headers: req.headers,
          secret: githubSecret,
          store,
          onRework: reworkHandler,
        });
        return send(res, out.status, out.body);
      }
      if (req.method === 'POST' && p === '/webhooks/sentry') {
        const out = await handleSentryWebhook({
          rawBody: await readBody(req),
          headers: req.headers,
          secret: sentrySecret,
          store,
          onHeal: healHandler,
        });
        return send(res, out.status, out.body);
      }
      if (req.method === 'GET' && p === '/api/runs') {
        const auth = authenticateRequest(req, { ...authOpts, requiredPermission: 'read' });
        if (!auth.ok) return send(res, auth.status, { error: auth.error });
        return send(res, 200, { runs: store.listRuns() });
      }
      if (req.method === 'POST' && p === '/api/runs') {
        const auth = authenticateRequest(req, { ...authOpts, requiredPermission: 'worker' });
        if (!auth.ok) return send(res, auth.status, { error: auth.error });
        const run = JSON.parse((await readBody(req)).toString('utf8'));
        store.upsertRun(run);
        store.appendAudit({
          actor: auth.user.sub,
          role: auth.user.role,
          action: 'run.upsert',
          target: run.id,
          detail: { status: run.status },
        });
        return send(res, 201, { ok: true, run });
      }
      if (req.method === 'POST' && p === '/api/tasks') {
        const auth = authenticateRequest(req, { ...authOpts, requiredPermission: 'worker' });
        if (!auth.ok) return send(res, auth.status, { error: auth.error });
        const task = JSON.parse((await readBody(req)).toString('utf8'));
        store.upsertTask(task);
        return send(res, 201, { ok: true, task });
      }
      const approveMatch = /^\/api\/tasks\/([^/]+)\/approve$/.exec(p);
      if (req.method === 'POST' && approveMatch) {
        const taskId = decodeURIComponent(approveMatch[1]);
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        const perm = requiresSecurityApproval(root, store, taskId) ? 'approve:security' : 'approve';
        const auth = authenticateRequest(req, { ...authOpts, requiredPermission: perm });
        if (!auth.ok) return send(res, auth.status, { error: auth.error });
        const rec = store.recordApproval({
          taskId,
          approver: auth.user.sub,
          role: auth.user.role,
          decision: body.decision ?? 'approve',
          diffHash: body.diffHash ?? '',
          note: body.note ?? '',
        });
        store.appendAudit({
          actor: auth.user.sub,
          role: auth.user.role,
          action: 'task.approve',
          target: taskId,
          detail: rec,
        });
        return send(res, 200, { ok: true, approval: rec });
      }
      if (req.method === 'GET' && p === '/api/audit/verify') {
        const auth = authenticateRequest(req, { ...authOpts, requiredPermission: 'audit:export' });
        if (!auth.ok) return send(res, auth.status, { error: auth.error });
        return send(res, 200, store.verifyAuditChain());
      }
      if (req.method === 'GET' && p === '/api/jobs') {
        const auth = authenticateRequest(req, { ...authOpts, requiredPermission: 'read' });
        if (!auth.ok) return send(res, auth.status, { error: auth.error });
        return send(res, 200, { jobs: store.listJobs() });
      }
      return send(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      return send(res, error.message === 'BODY_TOO_LARGE' ? 413 : 400, { error: error.message });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  return {
    url: `http://${host}:${address.port}`,
    port: address.port,
    store,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      store.close();
    },
  };
}
