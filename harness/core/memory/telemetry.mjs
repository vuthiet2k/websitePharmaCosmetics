// Telemetry (ADR-0011): mỗi lần chạy task ghi 1 dòng `telemetry/runs.jsonl` ở vault (spool khi vắng) — nguồn bền —
// và 1 hàng bảng SQLite `telemetry` trong memory.db (cache, dựng lại từ jsonl khi reindex).
import fs from 'node:fs';
import path from 'node:path';
import { readJson, exists } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { archiveContext, writeArtifact, spoolDir } from '../archiver.mjs';
import { openDb, dbFile, locateVaultDir } from './store.mjs';

export const TELEMETRY_REL = 'telemetry/runs.jsonl';
const COLS = [
  'at',
  'runId',
  'taskId',
  'stack',
  'risk',
  'taskType',
  'profile',
  'provider',
  'model',
  'attempts',
  'durationMs',
  'costEstimate',
  'passFirstTry',
  'outcome',
  'errorCodes',
];

export function ensureTelemetryTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS telemetry (
    at TEXT, runId TEXT, taskId TEXT, stack TEXT, risk TEXT, taskType TEXT, profile TEXT, provider TEXT, model TEXT,
    attempts INTEGER, durationMs INTEGER, costEstimate REAL, passFirstTry INTEGER, outcome TEXT, errorCodes TEXT);
    CREATE INDEX IF NOT EXISTS telemetry_ctx ON telemetry (stack, risk, taskType, provider);`);
}

function insertRows(db, rows) {
  const stmt = db.prepare(`INSERT INTO telemetry (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`);
  for (const r of rows) {
    stmt.run(
      ...COLS.map((c) => {
        if (c === 'passFirstTry') return r.passFirstTry ? 1 : 0;
        if (c === 'errorCodes') return JSON.stringify(r.errorCodes ?? []);
        return r[c] ?? null;
      }),
    );
  }
}

const fromRow = (r) => ({ ...r, passFirstTry: r.passFirstTry === 1, errorCodes: JSON.parse(r.errorCodes || '[]') });

/** Ước tính chi phí: `usage.costUsd` nếu provider báo, ngược lại token × `router.pricing[model]` (USD / 1K token). */
export function estimateCost(usage = {}, model, config = {}) {
  if (typeof usage.costUsd === 'number' && usage.costUsd > 0) return usage.costUsd;
  const price = config.router?.pricing?.[model];
  if (!price) return 0;
  return ((usage.inputTokens ?? 0) * (price.inPer1k ?? 0) + (usage.outputTokens ?? 0) * (price.outPer1k ?? 0)) / 1000;
}

export function parseJsonl(text) {
  return text
    .split('\n')
    .filter((l) => l.trim())
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
}

/** Mọi dòng telemetry trong vault + spool (nguồn sự thật). */
export function readTelemetrySources(root, { vaultDir, env } = {}) {
  const project = readJson(projectPaths(root).project, null);
  const dirs = [];
  const vdir = vaultDir === undefined ? locateVaultDir(root, env) : vaultDir;
  if (vdir) dirs.push(vdir);
  if (project) dirs.push(spoolDir(root, project.projectId));
  const rows = [];
  for (const d of dirs) {
    const f = path.join(d, TELEMETRY_REL);
    if (exists(f)) rows.push(...parseJsonl(fs.readFileSync(f, 'utf8')));
  }
  return rows;
}

export async function rebuildTelemetry(root, opts = {}) {
  const db = await openDb(dbFile(root));
  try {
    ensureTelemetryTable(db);
    db.exec('DELETE FROM telemetry');
    const rows = readTelemetrySources(root, opts);
    db.exec('BEGIN');
    insertRows(db, rows);
    db.exec('COMMIT');
    return rows.length;
  } finally {
    db.close();
  }
}

export async function recordTelemetry(root, row, { env, config } = {}) {
  const ctx = archiveContext(root, { vaultDir: locateVaultDir(root, env), config });
  writeArtifact({ ...ctx, append: true }, TELEMETRY_REL, `${JSON.stringify(row)}\n`);
  const db = await openDb(dbFile(root));
  try {
    ensureTelemetryTable(db);
    insertRows(db, [row]);
  } finally {
    db.close();
  }
  return row;
}

/** @param {{stack?:string, risk?:string, taskType?:string, provider?:string}} filter */
export async function queryTelemetry(root, filter = {}, opts = {}) {
  const db = await openDb(dbFile(root));
  try {
    ensureTelemetryTable(db);
    if (!db.prepare('SELECT COUNT(*) AS n FROM telemetry').get().n && readTelemetrySources(root, opts).length) {
      db.close();
      await rebuildTelemetry(root, opts);
      return queryTelemetry(root, filter, opts);
    }
    const keys = Object.keys(filter).filter((k) => filter[k] !== undefined && COLS.includes(k));
    const where = keys.length ? `WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}` : '';
    return db
      .prepare(`SELECT * FROM telemetry ${where} ORDER BY at`)
      .all(...keys.map((k) => filter[k]))
      .map(fromRow);
  } finally {
    if (db.isOpen) db.close();
  }
}

/** Thống kê theo nhóm (provider | stack | risk | taskType | profile | model). */
export async function telemetryStats(root, { by = 'provider' } = {}, opts = {}) {
  if (!COLS.includes(by)) throw new Error(`Không nhóm được theo ${by}`);
  const rows = await queryTelemetry(root, {}, opts);
  const groups = {};
  for (const r of rows) {
    const g = (groups[r[by] ?? '(none)'] ??= { runs: 0, done: 0, passFirstTry: 0, attempts: 0, cost: 0, ms: 0 });
    g.runs += 1;
    g.done += r.outcome === 'DONE' ? 1 : 0;
    g.passFirstTry += r.passFirstTry ? 1 : 0;
    g.attempts += r.attempts ?? 0;
    g.cost += r.costEstimate ?? 0;
    g.ms += r.durationMs ?? 0;
  }
  const out = {};
  for (const [k, g] of Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))) {
    out[k] = {
      runs: g.runs,
      successRate: Number((g.done / g.runs).toFixed(3)),
      passFirstTryRate: Number((g.passFirstTry / g.runs).toFixed(3)),
      avgAttempts: Number((g.attempts / g.runs).toFixed(2)),
      totalCost: Number(g.cost.toFixed(4)),
      avgDurationMs: Math.round(g.ms / g.runs),
    };
  }
  return { by, total: rows.length, groups: out };
}
