// Định tuyến API Mission Control. Dự án được chọn theo projectId (fleet registry + dự án hiện tại).
import path from 'node:path';
import { ingestIncident } from '../healing/ingest.mjs';
import { listIncidents } from '../healing/list.mjs';
import { readJson } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { approve } from '../approve.mjs';
import { fleetStatus, fleetVaults, fleetProjects } from '../fleet/index.mjs';
import { brainVersionOf } from '../fleet/snapshot.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { loadConfig } from '../config.mjs';
import { dagOf, timelineOf, approvalsOf, evidenceList, evidenceFile, telemetryOf, proposalsOf } from './data.mjs';

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });

function projectMap(ctx) {
  const v = ctx.root ? locateVaultDir(ctx.root, ctx.env) : null;
  const extra = v ? [path.dirname(path.dirname(v))] : [];
  const map = new Map();
  for (const e of fleetProjects(fleetVaults({ env: ctx.env, extra }))) if (e.root) map.set(e.projectId, e.root);
  const current = ctx.root ? readJson(projectPaths(ctx.root).project, null) : null;
  if (current) map.set(current.projectId, ctx.root);
  return { map, current: current?.projectId ?? null, extra };
}

function rootOf(ctx, pid) {
  const root = projectMap(ctx).map.get(pid);
  if (!root) throw fail(404, 'PROJECT_UNKNOWN', `Không có dự án ${pid}`);
  return root;
}

const ROUTES = [
  ['GET', /^\/api\/projects\/([\w-]+)\/healing$/, (ctx, [pid]) => ({ incidents: listIncidents(rootOf(ctx, pid)) })],
  [
    'POST',
    /^\/api\/projects\/([\w-]+)\/heal\/ingest$/,
    (ctx, [pid], _url, body) => {
      const root = rootOf(ctx, pid);
      return ingestIncident(root, body, loadConfig(root), { env: ctx.env });
    },
  ],
  [
    'GET',
    /^\/api\/session$/,
    (ctx) => {
      const { map, current } = projectMap(ctx);
      const projects = [...map.entries()].map(([projectId, root]) => ({
        projectId,
        slug: readJson(projectPaths(root).project, {}).slug,
      }));
      return { brainVersion: brainVersionOf(ctx.brainRoot), current, projects };
    },
  ],
  [
    'GET',
    /^\/api\/fleet$/,
    (ctx) => {
      const { extra } = projectMap(ctx);
      return fleetStatus({ brainRoot: ctx.brainRoot, env: ctx.env, vaults: extra });
    },
  ],
  ['GET', /^\/api\/projects\/([\w-]+)\/dag$/, (ctx, [pid]) => dagOf(rootOf(ctx, pid))],
  [
    'GET',
    /^\/api\/projects\/([\w-]+)\/timeline$/,
    (ctx, [pid], url) => timelineOf(rootOf(ctx, pid), Number(url.searchParams.get('limit') ?? 200)),
  ],
  ['GET', /^\/api\/projects\/([\w-]+)\/approvals$/, (ctx, [pid]) => ({ approvals: approvalsOf(rootOf(ctx, pid)) })],
  [
    'POST',
    /^\/api\/projects\/([\w-]+)\/approvals\/([\w.-]+)$/,
    (ctx, [pid, taskId], _url, body) => {
      const decision = body?.decision === 'reject' ? 'reject' : 'approve';
      if (body?.decision !== decision) throw fail(400, 'BAD_DECISION', 'decision phải là approve | reject');
      if (decision === 'reject' && !body.note) throw fail(400, 'NOTE_REQUIRED', 'Từ chối cần ghi chú lý do');
      const env = { ...ctx.env, HARNESS_ROLE: 'human' };
      const root = rootOf(ctx, pid);
      if (loadConfig(root).governance?.requireSignatures && !body.signature)
        throw fail(403, 'SIGNATURE_REQUIRED', 'Sign locally with your reviewer key before submitting');
      return approve(root, taskId, {
        env,
        approver: body.approver || undefined,
        by: body.by,
        role: body.role,
        signature: body.signature,
        note: body.note,
        decision,
      });
    },
  ],
  [
    'GET',
    /^\/api\/projects\/([\w-]+)\/evidence$/,
    (ctx, [pid]) => ({ bundles: evidenceList(rootOf(ctx, pid), ctx.env) }),
  ],
  [
    'GET',
    /^\/api\/projects\/([\w-]+)\/evidence\/([\w.-]+\.json)$/,
    (ctx, [pid, file]) => {
      const r = evidenceFile(rootOf(ctx, pid), ctx.env, file);
      if (!r) throw fail(404, 'EVIDENCE_UNKNOWN', file);
      return r;
    },
  ],
  ['GET', /^\/api\/projects\/([\w-]+)\/telemetry$/, (ctx, [pid]) => telemetryOf(rootOf(ctx, pid), ctx.env)],
  ['GET', /^\/api\/projects\/([\w-]+)\/proposals$/, (ctx, [pid]) => ({ proposals: proposalsOf(rootOf(ctx, pid)) })],
];

export async function routeApi({ method, url, body, ctx }) {
  for (const [m, re, fn] of ROUTES) {
    const hit = re.exec(url.pathname);
    if (hit && m === method) return { status: 200, body: await fn(ctx, hit.slice(1), url, body) };
  }
  throw fail(404, 'NOT_FOUND', `${method} ${url.pathname}`);
}
