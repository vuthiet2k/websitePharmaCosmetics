// Resolve local modules without importing/executing project code. Package roots come from the repository itself.
import fs from 'node:fs';
import path from 'node:path';
import { isInside, toPosix, readText } from '../util/fsx.mjs';
import { languageOf } from './polyglot.mjs';

const JS = ['', '.mjs', '.js', '.ts', '.tsx', '.jsx', '.cjs', '.vue', '/index.mjs', '/index.js', '/index.ts'];

function existing(root, candidates) {
  return [...new Set(candidates)].filter((file) => {
    const full = path.resolve(root, file);
    return isInside(root, full) && fs.existsSync(full) && fs.lstatSync(full).isFile();
  });
}

function rustBase(root, from, source) {
  const dir = path.posix.dirname(from);
  if (source.startsWith('crate::')) {
    let candidate = dir;
    while (candidate !== '.') {
      if (['lib.rs', 'main.rs'].some((name) => fs.existsSync(path.join(root, candidate, name)))) return candidate;
      candidate = path.posix.dirname(candidate);
    }
    return from.includes('/') ? from.split('/')[0] : '.';
  }
  if (source.startsWith('super::')) return path.posix.dirname(dir);
  const name = path.posix.basename(from, '.rs');
  return ['lib', 'main', 'mod'].includes(name) ? dir : path.posix.join(dir, name);
}

export function resolveModules(root, from, source) {
  const language = languageOf(from);
  if (language === 'python') {
    const dots = /^\.+/.exec(source)?.[0].length ?? 0;
    let base = path.posix.dirname(from);
    for (let level = 1; level < dots; level += 1) base = path.posix.dirname(base);
    const module = source.slice(dots).replaceAll('.', '/');
    const roots = dots ? [path.posix.join(base, module)] : [module, `${from.split('/')[0]}/${module}`];
    return existing(
      root,
      roots.flatMap((item) => [`${item}.py`, `${item}/__init__.py`]),
    );
  }
  if (language === 'go') {
    const module = /^module\s+(\S+)/m.exec(readText(path.join(root, 'go.mod'), ''))?.[1];
    const local = module && source.startsWith(`${module}/`) ? source.slice(module.length + 1) : source;
    const directory = path.resolve(root, local);
    if (!isInside(root, directory) || !fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory()) return [];
    return existing(
      root,
      fs
        .readdirSync(directory)
        .filter((name) => name.endsWith('.go') && !name.endsWith('_test.go'))
        .map((name) => `${local}/${name}`),
    );
  }
  if (language === 'rust') {
    if (!/^(crate|self|super)::/.test(source)) return [];
    const base = rustBase(root, from, source);
    const parts = source.replace(/^(crate|self|super)::/, '').split('::');
    while (parts.length) {
      const candidate = path.posix.join(base, ...parts);
      const found = existing(root, [`${candidate}.rs`, `${candidate}/mod.rs`]);
      if (found.length) return found;
      parts.pop();
    }
    return [];
  }
  if (!source.startsWith('.')) return [];
  const base = toPosix(path.posix.normalize(path.posix.join(path.posix.dirname(from), source)));
  const found = existing(
    root,
    JS.map((extension) => `${base}${extension}`),
  );
  return found.length ? [found[0]] : [base];
}
