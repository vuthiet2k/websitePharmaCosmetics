// Append-only hash chains are pinned by a private checkpoint outside the sandbox/repository.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonical } from '../evidence/bundle.mjs';
import { keyDirectory } from '../evidence/keys.mjs';
import { readJson, ensureDir, isInside } from '../util/fsx.mjs';
import { withLock } from '../util/mutex.mjs';

const digest = (value) => crypto.createHash('sha256').update(canonical(value)).digest('hex');
const mac = (secret, value) =>
  crypto.createHmac('sha256', Buffer.from(secret, 'base64')).update(canonical(value)).digest('hex');

function locations(root, env, stream) {
  if (!/^[a-z][a-z0-9-]*$/.test(stream)) throw new Error('Invalid audit stream');
  const project = readJson(path.join(root, '.agent/project.json'));
  if (!/^[a-z0-9-]+$/.test(project.projectId)) throw new Error('Invalid audit project identity');
  const directory = path.resolve(keyDirectory(env), 'audit-anchors');
  if (isInside(root, directory)) throw new Error('Audit checkpoint must be outside the repository');
  return {
    log: path.join(root, '.agent/state', `${stream}.jsonl`),
    anchor: path.join(directory, `${project.projectId}-${stream}.json`),
    projectId: project.projectId,
  };
}

function checkpoint(projectId, stream, count, head) {
  return { projectId, stream, count, head };
}

function inspect(paths, stream) {
  const anchor = readJson(paths.anchor, null);
  const lines = fs.existsSync(paths.log) ? fs.readFileSync(paths.log, 'utf8').split('\n').filter(Boolean) : [];
  if (!anchor && !lines.length) return { ok: true, count: 0, head: null, anchor: null };
  if (!anchor) throw new Error('Audit checkpoint missing for existing history');
  const { secret, signature, ...body } = anchor;
  if (typeof secret !== 'string' || Buffer.from(secret, 'base64').length !== 32 || mac(secret, body) !== signature) {
    throw new Error('Audit checkpoint authentication failed');
  }
  let head = null;
  for (const [index, line] of lines.entries()) {
    const { hash, ...entry } = JSON.parse(line);
    if (entry.seq !== index + 1 || entry.prevHash !== head || digest(entry) !== hash) {
      throw new Error(`Audit chain altered at entry ${index + 1}`);
    }
    head = hash;
  }
  const expected = checkpoint(paths.projectId, stream, lines.length, head);
  if (canonical(body) !== canonical(expected)) throw new Error('Audit history truncated or checkpoint out of sync');
  return { ok: true, count: lines.length, head, anchor };
}

export function verifyAudit(root, { env = process.env, stream = 'governance-audit' } = {}) {
  try {
    const status = inspect(locations(root, env, stream), stream);
    return { ok: true, stream, count: status.count, head: status.head };
  } catch (error) {
    return { ok: false, stream, error: error.message };
  }
}

export function appendAudit(root, event, { env = process.env, stream = 'governance-audit', maxEntries = 10000 } = {}) {
  const paths = locations(root, env, stream);
  ensureDir(path.dirname(paths.log));
  ensureDir(path.dirname(paths.anchor));
  return withLock(`${paths.anchor}.lock`, () => {
    if (fs.existsSync(paths.log) && fs.lstatSync(paths.log).isSymbolicLink())
      throw new Error('Audit log symlink refused');
    const state = inspect(paths, stream);
    if (state.count >= maxEntries) throw new Error('Audit entry budget exhausted; archive before continuing');
    const secret = state.anchor?.secret ?? crypto.randomBytes(32).toString('base64');
    const entry = { seq: state.count + 1, at: new Date().toISOString(), prevHash: state.head, event };
    const hash = digest(entry);
    const body = checkpoint(paths.projectId, stream, entry.seq, hash);
    const anchor = { ...body, secret, signature: mac(secret, body) };
    if (!state.anchor) {
      const empty = checkpoint(paths.projectId, stream, 0, null);
      fs.writeFileSync(paths.anchor, JSON.stringify({ ...empty, secret, signature: mac(secret, empty) }), {
        flag: 'wx',
        mode: 0o600,
      });
    }
    fs.appendFileSync(paths.log, `${JSON.stringify({ ...entry, hash })}\n`, { mode: 0o600 });
    const next = `${paths.anchor}.next`;
    fs.writeFileSync(next, JSON.stringify(anchor), { flag: 'wx', mode: 0o600 });
    fs.renameSync(next, paths.anchor);
    return { seq: entry.seq, hash };
  });
}
