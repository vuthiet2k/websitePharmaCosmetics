// Stage the trusted Node-only acceptance dependency closure, not a host directory mount or project-supplied code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isInside } from '../util/fsx.mjs';
import { sandboxDirectory } from './env.mjs';

const CORE = fileURLToPath(new URL('../', import.meta.url));

export function stageRuntime(root, entry = 'sandbox/acceptance-job.mjs') {
  const relative = `.agent/state/sandbox/runtime-${crypto.randomUUID()}`;
  const destination = sandboxDirectory(root, relative);
  const pending = [entry];
  const copied = new Set();
  while (pending.length) {
    const item = pending.pop();
    if (copied.has(item)) continue;
    if (copied.size >= 64) throw new Error('Runtime dependency budget exceeded');
    const source = path.resolve(CORE, item);
    if (!isInside(CORE, source) || path.extname(source) !== '.mjs') throw new Error('Invalid runtime module');
    const text = fs.readFileSync(source, 'utf8');
    const target = path.join(destination, item);
    sandboxDirectory(destination, path.dirname(item).split(path.sep).join('/'));
    fs.writeFileSync(target, text, { flag: 'wx', mode: 0o600 });
    copied.add(item);
    for (const match of text.matchAll(/(?:import|export)\s+(?:[^'";]*?\s+from\s*)?['"]([^'"]+)['"]/g)) {
      const dependency = match[1];
      if (dependency.startsWith('node:')) continue;
      if (!dependency.startsWith('.')) throw new Error('Sandbox runtime must use Node builtins only');
      pending.push(path.relative(CORE, path.resolve(path.dirname(source), dependency)));
    }
  }
  return { relative, entry: path.join(destination, entry), modules: [...copied] };
}
