// Bộ nhớ dài hạn (docs/02 §6, P6): SQLite FTS5 qua node:sqlite. memory.db là cache dựng lại được từ vault + spool.
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, walkFiles, readJson, exists } from '../util/fsx.mjs';
import { projectPaths, loadMachine, resolveVault, vaultProjectDir } from '../paths.mjs';
import { spoolDir } from '../archiver.mjs';

const TEXT = /\.(md|txt|log|jsonl?|patch)$/;
let sqlite = null;

export async function openDb(file) {
  if (!sqlite) {
    const prev = process.emitWarning;
    process.emitWarning = (w, ...rest) => (String(w).includes('SQLite') ? undefined : prev.call(process, w, ...rest));
    try {
      sqlite = await import('node:sqlite');
    } finally {
      process.emitWarning = prev;
    }
  }
  ensureDir(path.dirname(file));
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS docs
      USING fts5(path, kind, source, content, tokenize='unicode61 remove_diacritics 2');
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);`);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function checkFts5() {
  try {
    const db = await openDb(':memory:');
    try {
      db.exec("INSERT INTO docs VALUES ('a','b','c','xin chao')");
      return { ok: true, detail: 'node:sqlite + FTS5' };
    } finally {
      db.close();
    }
  } catch (error) {
    const detail = `Node ${process.version}: ${error.message}. Chọn bản Node có SQLite FTS5 rồi chạy haness doctor.`;
    return { ok: false, detail };
  }
}

export function dbFile(root) {
  return path.join(projectPaths(root).cache, 'memory.db');
}

function kindOf(rel) {
  const top = rel.split('/')[0];
  return ['archive', 'sessions', 'failed-diffs', 'db-backups', 'screenshots'].includes(top) ? top : 'note';
}

function chunks(text, size = 4000) {
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [''];
}

export function locateVaultDir(root, env = process.env) {
  const p = projectPaths(root);
  const project = readJson(p.project, null);
  if (!project) return null;
  const vault = resolveVault({
    vaultId: project.vaultId,
    env,
    machine: loadMachine(env),
    machineLocal: readJson(p.machineLocal, null),
  });
  return vault ? vaultProjectDir(vault.root, project.projectId) : null;
}

/** Dựng lại index từ vault + spool + ghi chú hot (.agent/progress.txt, decisions.md). */
export async function reindex(root, { vaultDir, env } = {}) {
  const p = projectPaths(root);
  const project = readJson(p.project, null);
  const sources = [];
  const vdir = vaultDir === undefined ? locateVaultDir(root, env) : vaultDir;
  if (vdir) sources.push({ dir: vdir, source: 'vault' });
  if (project) sources.push({ dir: spoolDir(root, project.projectId), source: 'spool' });
  // Không xoá memory.db: thay nội dung trong 1 transaction để lỗi giữa chừng vẫn giữ chỉ mục cũ.
  const db = await openDb(dbFile(root));
  try {
    db.exec('BEGIN');
    try {
      const count = fillDocs(db, p, sources);
      db.exec('COMMIT');
      return { documents: count, sources: sources.map((s) => s.source) };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.close();
  }
}

function fillDocs(db, p, sources) {
  db.exec('DELETE FROM docs');
  const insert = db.prepare('INSERT INTO docs (path, kind, source, content) VALUES (?, ?, ?, ?)');
  let count = 0;
  for (const { dir, source } of sources) {
    for (const rel of walkFiles(dir).filter((f) => TEXT.test(f))) {
      for (const c of chunks(fs.readFileSync(path.join(dir, rel), 'utf8'))) {
        insert.run(rel, kindOf(rel), source, c);
        count += 1;
      }
    }
  }
  for (const [abs, rel] of [
    [p.progress, '.agent/progress.txt'],
    [p.decisions, '.agent/decisions.md'],
  ]) {
    if (exists(abs)) {
      insert.run(rel, 'note', 'hot', fs.readFileSync(abs, 'utf8'));
      count += 1;
    }
  }
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('indexedAt', new Date().toISOString());
  return count;
}

// Biến chuỗi người dùng thành truy vấn FTS5 an toàn (mỗi từ là một cụm trong nháy kép).
export function toFtsQuery(q) {
  const terms = String(q)
    .split(/\s+/)
    .map((t) => t.replace(/"/g, ''))
    .filter(Boolean);
  return terms.map((t) => `"${t}"`).join(' ');
}

export async function search(root, q, { limit = 10 } = {}) {
  const file = dbFile(root);
  if (!exists(file)) await reindex(root);
  const db = await openDb(file);
  try {
    const rows = db
      .prepare(
        `SELECT path, kind, source, snippet(docs, 3, '[', ']', '…', 12) AS snippet, bm25(docs) AS score
      FROM docs WHERE docs MATCH ? ORDER BY score LIMIT ?`,
      )
      .all(toFtsQuery(q), limit);
    return rows.map((r) => ({ ...r, score: Number(r.score.toFixed(3)) }));
  } finally {
    db.close();
  }
}
