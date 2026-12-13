// Nguồn của Failure Miner: transitions.log (FAIL/REJECT/BLOCKED), failed-diffs/*.patch (vault + spool).
import fs from 'node:fs';
import path from 'node:path';
import { readText, readJson, walkFiles, exists } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { spoolDir } from '../archiver.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { reconstructPatch } from './patch-source.mjs';

/** Dòng transitions.log: `at | taskId | from | to | actor | evidenceJSON`. */
export function parseTransitions(text) {
  const out = [];
  for (const line of String(text ?? '').split('\n')) {
    const parts = line.split(' | ');
    if (parts.length < 5) continue;
    const [at, taskId, from, to, actor] = parts;
    let evidence = null;
    const raw = parts.slice(5).join(' | ').trim();
    if (raw) {
      try {
        evidence = JSON.parse(raw);
      } catch {
        evidence = null;
      }
    }
    out.push({ at, taskId, from, to, actor, evidence });
  }
  return out;
}

export function failureEvents(transitions) {
  const out = [];
  for (const t of transitions) {
    const ev = t.evidence ?? {};
    if (ev.verdict === 'FAIL') {
      (ev.gates ?? []).forEach((gate, i) =>
        out.push({ kind: 'gate', taskId: t.taskId, gate, detail: ev.details?.[i] ?? '' }),
      );
    } else if (ev.verdict === 'REJECT') {
      for (const issue of ev.issues ?? ['(không ghi issue)'])
        out.push({ kind: 'reject', taskId: t.taskId, detail: issue });
    } else if (t.to === 'BLOCKED') {
      out.push({ kind: 'blocked', taskId: t.taskId, detail: ev.reason ?? ev.stage ?? 'BLOCKED' });
    }
  }
  return out;
}

/** Dòng thêm (+) theo file của một patch git. */
export function addedLinesByFile(patch) {
  const out = {};
  let file = null;
  for (const line of String(patch).split('\n')) {
    const m = /^\+\+\+ b\/(.+)$/.exec(line);
    if (m) {
      file = m[1];
      continue;
    }
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (file && line.startsWith('+')) (out[file] ??= []).push(line.slice(1));
  }
  return out;
}

/** Tên file `<taskId>-<runId>-a<n>.patch` → taskId (task id chứa '-' nên dò theo id đã biết). */
export function taskOfPatch(name, knownIds) {
  const ids = [...knownIds].sort((a, b) => b.length - a.length);
  return ids.find((id) => name.startsWith(`${id}-`)) ?? name.replace(/-[^-]+-[^-]+\.patch$/, '');
}

export function loadSources(root, { vaultDir, env } = {}) {
  const p = projectPaths(root);
  const transitions = parseTransitions(readText(p.transitions, ''));
  const project = readJson(p.project, null);
  const dirs = [];
  const vdir = vaultDir === undefined ? locateVaultDir(root, env) : vaultDir;
  if (vdir) dirs.push(vdir);
  if (project) dirs.push(spoolDir(root, project.projectId));
  const ids = new Set(transitions.map((t) => t.taskId));
  const patches = [];
  let bytes = 0;
  for (const d of dirs) {
    const dir = path.join(d, 'failed-diffs');
    if (!exists(dir)) continue;
    for (const f of walkFiles(dir).filter((x) => x.endsWith('.patch'))) {
      if (patches.length >= 500) throw new Error('Archive failed diffs before exceeding the learning input budget');
      const file = path.join(dir, f);
      const size = fs.statSync(file).size;
      bytes += size;
      if (size > 2 * 1024 * 1024 || bytes > 32 * 1024 * 1024) throw new Error('Failed-diff byte budget exceeded');
      const text = fs.readFileSync(file, 'utf8');
      const added = addedLinesByFile(text);
      patches.push({
        name: f,
        taskId: taskOfPatch(path.basename(f), ids),
        added,
        ...reconstructPatch(root, text, added),
      });
    }
  }
  return { transitions, failures: failureEvents(transitions), patches };
}
