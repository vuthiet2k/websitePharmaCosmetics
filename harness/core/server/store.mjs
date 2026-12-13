// Persistent SQLite-WAL Control Plane store (ADR-0022): runs, tasks, approvals, webhooks, jobs, hash-chained audit.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { canonical } from '../evidence/bundle.mjs';
import { nowIso } from '../util/fsx.mjs';
import { CONTROL_PLANE_SCHEMA } from './schema.mjs';

const sha256 = (value) => crypto.createHash('sha256').update(canonical(value)).digest('hex');

export function openControlStore(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
  db.exec(CONTROL_PLANE_SCHEMA);

  const upsertRun = (run) => {
    const now = nowIso();
    db.prepare(
      `INSERT INTO runs (id, project_id, status, payload, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status=excluded.status, payload=excluded.payload, updated_at=excluded.updated_at`,
    ).run(run.id, run.projectId ?? 'default', run.status ?? 'RUNNING', JSON.stringify(run), run.createdAt ?? now, now);
    return run;
  };

  const listRuns = (limit = 100) =>
    db
      .prepare('SELECT payload FROM runs ORDER BY updated_at DESC LIMIT ?')
      .all(limit)
      .map((r) => JSON.parse(r.payload));

  const upsertTask = (task) => {
    const now = nowIso();
    db.prepare(
      `INSERT INTO tasks (id, run_id, status, risk, payload, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status=excluded.status, risk=excluded.risk, payload=excluded.payload, updated_at=excluded.updated_at`,
    ).run(task.id, task.runId ?? null, task.status ?? 'NEW', task.risk ?? 'normal', JSON.stringify(task), now);
    return task;
  };

  const listTasks = (limit = 200) =>
    db
      .prepare('SELECT payload FROM tasks ORDER BY updated_at DESC LIMIT ?')
      .all(limit)
      .map((r) => JSON.parse(r.payload));

  const recordApproval = (approval) => {
    const id = approval.id ?? `APR-${crypto.randomUUID().slice(0, 8)}`;
    const at = approval.at ?? nowIso();
    const record = { ...approval, id, at };
    db.prepare(
      `INSERT INTO approvals (id, task_id, approver, role, decision, diff_hash, payload, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      record.taskId,
      record.approver,
      record.role,
      record.decision,
      record.diffHash ?? '',
      JSON.stringify(record),
      at,
    );
    return record;
  };

  const listApprovals = (taskId = null) => {
    const rows = taskId
      ? db.prepare('SELECT payload FROM approvals WHERE task_id = ? ORDER BY created_at ASC').all(taskId)
      : db.prepare('SELECT payload FROM approvals ORDER BY created_at DESC LIMIT 200').all();
    return rows.map((r) => JSON.parse(r.payload));
  };

  const recordWebhookDelivery = ({ deliveryId, source, event, status = 'accepted', payload = {} }) => {
    const existing = db
      .prepare('SELECT delivery_id, status FROM webhook_deliveries WHERE delivery_id = ?')
      .get(deliveryId);
    if (existing) return { duplicate: true, deliveryId, status: existing.status };
    db.prepare(
      `INSERT INTO webhook_deliveries (delivery_id, source, event, status, payload, received_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(deliveryId, source, event, status, JSON.stringify(payload), nowIso());
    return { duplicate: false, deliveryId, status };
  };

  const appendAudit = ({ actor, role, action, target, detail = {} }) => {
    const last = db.prepare('SELECT seq, hash FROM audit_trail ORDER BY seq DESC LIMIT 1').get();
    const seq = (last?.seq ?? 0) + 1;
    const prevHash = last?.hash ?? null;
    const at = nowIso();
    const detailJson = canonical(detail);
    const hash = sha256({ seq, at, actor, role, action, target, detail: detailJson, prevHash });
    db.prepare(
      `INSERT INTO audit_trail (seq, at, actor, role, action, target, detail, prev_hash, hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(seq, at, actor, role, action, target, detailJson, prevHash, hash);
    return { seq, at, actor, role, action, target, prevHash, hash };
  };

  const verifyAuditChain = () => {
    const rows = db.prepare('SELECT * FROM audit_trail ORDER BY seq ASC').all();
    let prevHash = null;
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const expected = sha256({
        seq: r.seq,
        at: r.at,
        actor: r.actor,
        role: r.role,
        action: r.action,
        target: r.target,
        detail: r.detail,
        prevHash: r.prev_hash ?? null,
      });
      if (r.seq !== i + 1 || (r.prev_hash ?? null) !== prevHash || r.hash !== expected) {
        return { ok: false, count: rows.length, tamperedAt: r.seq, head: prevHash };
      }
      prevHash = r.hash;
    }
    return { ok: true, count: rows.length, tamperedAt: null, head: prevHash };
  };

  const listAudit = (limit = 200) => db.prepare('SELECT * FROM audit_trail ORDER BY seq DESC LIMIT ?').all(limit);

  const upsertJob = (job) => {
    const now = nowIso();
    db.prepare(
      `INSERT INTO worker_jobs (id, kind, status, worker_id, attempts, payload, result, error, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status=excluded.status, worker_id=excluded.worker_id, attempts=excluded.attempts,
       result=excluded.result, error=excluded.error, updated_at=excluded.updated_at`,
    ).run(
      job.id,
      job.kind,
      job.status,
      job.workerId ?? null,
      job.attempts ?? 0,
      JSON.stringify(job.payload ?? {}),
      job.result === undefined ? null : JSON.stringify(job.result),
      job.error ?? null,
      now,
    );
    return job;
  };

  const getJob = (id) => {
    const r = db.prepare('SELECT * FROM worker_jobs WHERE id = ?').get(id);
    if (!r) return null;
    return {
      id: r.id,
      kind: r.kind,
      status: r.status,
      workerId: r.worker_id,
      attempts: r.attempts,
      payload: JSON.parse(r.payload),
      result: r.result ? JSON.parse(r.result) : null,
      error: r.error,
      updatedAt: r.updated_at,
    };
  };

  const listJobs = (limit = 200) =>
    db
      .prepare('SELECT id FROM worker_jobs ORDER BY updated_at DESC LIMIT ?')
      .all(limit)
      .map((r) => getJob(r.id));

  return {
    db,
    upsertRun,
    listRuns,
    upsertTask,
    listTasks,
    recordApproval,
    listApprovals,
    recordWebhookDelivery,
    appendAudit,
    verifyAuditChain,
    listAudit,
    upsertJob,
    getJob,
    listJobs,
    close: () => db.close(),
  };
}
