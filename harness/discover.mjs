// discover.mjs — Discover-First: liệt kê task, file `uses`, capabilities liên quan (docs/05 §1).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';
import { findProjectRoot, readJson, toPosix } from './paths.mjs';

export function findTask(featureList, id) {
  const list = Array.isArray(featureList) ? featureList : featureList?.features ?? featureList?.tasks ?? [];
  return list.find((t) => t.id === id) ?? null;
}

function walk(root, dir, exts, acc) {
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    const rel = toPosix(path.join(dir, e.name));
    if (e.isDirectory() && !['node_modules', '.git', 'dist'].includes(e.name)) walk(root, rel, exts, acc);
    else if (e.isFile() && exts.includes(path.extname(e.name).toLowerCase())) acc.push(rel);
  }
  return acc;
}

/** Quét export có tên trong các sourceRoots → capabilities.json. */
export function scanCapabilities(root, config) {
  const roots = [...(config.sourceRoots.serviceLayer ?? []), ...(config.sourceRoots.code ?? [])];
  const exts = config.fileTypes.sourceExt ?? ['.js', '.mjs', '.ts'];
  const items = [];
  for (const dir of roots) {
    for (const rel of walk(root, dir.replace(/\/$/, ''), exts, [])) {
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      const names = [...text.matchAll(/export\s+(?:async\s+)?(?:function|const|class)\s+(\w+)/g)].map((m) => m[1]);
      if (names.length) items.push({ file: rel, exports: names });
    }
  }
  return { generatedAt: new Date().toISOString(), items };
}

export function discover(root, taskId) {
  const config = loadConfig(root);
  const features = readJson(path.join(root, '.agent', 'feature_list.json'), []);
  const caps = scanCapabilities(root, config);
  const capFile = path.join(root, '.agent', 'state', 'capabilities.json');
  fs.mkdirSync(path.dirname(capFile), { recursive: true });
  fs.writeFileSync(capFile, JSON.stringify(caps, null, 2) + '\n');
  if (!taskId) return { capabilities: caps.items.length };
  const task = findTask(features, taskId);
  if (!task) return { error: `không có task ${taskId}` };
  const uses = (task.uses ?? []).map((f) => ({ file: f, exists: fs.existsSync(path.join(root, f)) }));
  const words = String(task.title ?? task.description ?? '').toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const related = caps.items.filter((c) => words.some((w) => c.file.toLowerCase().includes(w)));
  return { task: { id: task.id, title: task.title, filesAllowed: task.files_allowed ?? [] }, uses, related };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = findProjectRoot();
  const i = process.argv.indexOf('--task');
  const taskId = i > 0 ? process.argv[i + 1] : null;
  const res = root ? discover(root, taskId) : { error: 'chưa init' };
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  process.exitCode = res.error ? 1 : 0;
}
