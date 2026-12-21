// discover (docs/06, P4): capabilities.json (tài sản có sẵn + export qua AST) và discovery.ok cho task.
import fs from 'node:fs';
import path from 'node:path';
import { walkFiles, writeJson, readJson, exists, nowIso, lineCount } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { parsePolyglot, isPolyglotFile } from './ast/polyglot.mjs';
import { moduleInfo } from './ast/module-info.mjs';
import { loadFeatureList } from './state.mjs';
import { sessionFiles, currentTask } from './rules/session.mjs';
import { matchGlob } from './util/glob.mjs';

function rootsOf(config) {
  const sr = config.sourceRoots ?? {};
  const tagged = [];
  for (const r of sr.serviceLayer ?? []) tagged.push({ root: r, kind: 'service' });
  for (const r of sr.staticData ?? []) tagged.push({ root: r, kind: 'staticData' });
  if (sr.uiLibrary?.componentsDir) tagged.push({ root: sr.uiLibrary.componentsDir, kind: 'ui' });
  for (const r of sr.code ?? []) tagged.push({ root: r, kind: 'code' });
  return tagged.filter((t) => t.root && !/[*?]/.test(t.root));
}

async function describe(abs, rel, kind, env) {
  const text = fs.readFileSync(abs, 'utf8');
  const entry = { kind, lines: lineCount(text), exports: [], imports: [] };
  if (rel.endsWith('.json')) {
    try {
      const data = JSON.parse(text);
      entry.exports = Array.isArray(data) ? [`[${data.length}]`] : Object.keys(data).slice(0, 50);
    } catch {
      entry.parseError = true;
    }
  } else if (isPolyglotFile(rel)) {
    const parsed = await parsePolyglot(text, rel, env);
    const info = moduleInfo(parsed);
    entry.exports.push(...info.symbols.filter((symbol) => symbol.public).map((symbol) => symbol.name));
    entry.imports.push(...info.imports.map((item) => item.source));
    if (parsed.errors.length) entry.parseError = true;
  }
  entry.exports = [...new Set(entry.exports)];
  entry.imports = [...new Set(entry.imports)];
  return entry;
}

export async function discoverAll(root, config, env) {
  const exts = new Set([...(config.fileTypes?.scan ?? []), '.json']);
  const files = {};
  for (const { root: r, kind } of rootsOf(config)) {
    const dir = path.join(root, r);
    for (const f of walkFiles(dir)) {
      const rel = `${r.replace(/\/$/, '')}/${f}`;
      if (files[rel] || !exts.has(path.extname(f))) continue;
      files[rel] = await describe(path.join(dir, f), rel, kind, env);
    }
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  const caps = { schemaVersion: 1, adapter: config.adapter, files: sorted };
  writeJson(projectPaths(root).capabilities, caps);
  return caps;
}

export function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

export function suggest(missing, known, limit = 3) {
  const base = path.basename(missing).toLowerCase();
  return known
    .map((k) => ({ k, d: levenshtein(base, path.basename(k).toLowerCase()) }))
    .filter((x) => x.d <= Math.max(3, Math.floor(base.length / 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, limit)
    .map((x) => x.k);
}

export async function discoverTask(root, config, taskId, env) {
  const active = currentTask(root);
  const task = active?.id === taskId ? active : loadFeatureList(root).tasks.find((t) => t.id === taskId);
  if (!task) throw new HarnessError('TASK_UNKNOWN', `Không có task ${taskId}`);
  const caps = await discoverAll(root, config, env);
  const known = Object.keys(caps.files);
  const expanded = expandUses(task.uses ?? [], known, root);
  const missing = expanded.missing;
  if (missing.length) {
    const hints = missing.map((m) => `${m} → gợi ý: ${suggest(m, known).join(', ') || '(không có)'}`);
    throw new HarnessError('USES_MISSING', `uses không tồn tại:\n${hints.join('\n')}`, { details: hints });
  }
  const run = readJson(projectPaths(root).runState, null);
  const uses = expanded.paths.map((u) => ({ path: u, exports: caps.files[u]?.exports ?? [] }));
  const ok = { taskId, attempt: run?.taskId === taskId ? run.attempt : task.attempts, at: nowIso(), uses };
  writeJson(sessionFiles(root).discovery, ok);
  return ok;
}

function expandUses(patterns, known, root) {
  const paths = new Set();
  const missing = [];
  for (const pattern of patterns) {
    if (/[*?{[]/.test(pattern)) {
      const matches = known.filter((file) => matchGlob(file, pattern));
      if (!matches.length) missing.push(pattern);
      for (const file of matches) paths.add(file);
      continue;
    }
    if (!exists(path.join(root, pattern))) {
      missing.push(pattern);
      continue;
    }
    paths.add(pattern);
  }
  return { paths: [...paths].sort(), missing };
}
