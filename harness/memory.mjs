// memory.mjs — tra bộ nhớ lạnh: progress.txt, decisions.md và archive trên vault. `search "<từ khoá>"`.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectContext, resolveVault } from './paths.mjs';

function listFiles(dir, acc = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(full, acc);
    else if (/\.(md|txt|json|jsonl)$/i.test(e.name)) acc.push(full);
  }
  return acc;
}

/** Tìm không phân biệt hoa thường; trả về nhãn nguồn + số dòng + nội dung dòng. */
export function searchSources(sources, query, limit = 40) {
  const q = query.toLowerCase();
  const hits = [];
  for (const { label, file } of sources) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    text.split(/\r?\n/).forEach((line, i) => {
      if (hits.length >= limit || !line.toLowerCase().includes(q)) return;
      hits.push({ source: label, line: i + 1, text: line.trim() });
    });
  }
  return hits;
}

export function memorySources(root, vaultRoot, projectId) {
  const local = ['.agent/progress.txt', '.agent/decisions.md'].map((f) => ({ label: f, file: path.join(root, f) }));
  if (!vaultRoot || !projectId) return local;
  const base = path.join(vaultRoot, 'agent-memory', projectId);
  const cold = ['archive', 'sessions'].flatMap((d) => listFiles(path.join(base, d)));
  return [...local, ...cold.map((f) => ({ label: `vault:${path.relative(base, f).replace(/\\/g, '/')}`, file: f }))];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  const query = rest.join(' ').trim();
  if (cmd !== 'search' || !query) {
    process.stderr.write('Dùng: node harness/memory.mjs search "<từ khoá>"\n');
    process.exit(1);
  }
  const ctx = projectContext();
  const vault = ctx.root ? resolveVault(ctx) : { root: null };
  const hits = searchSources(memorySources(ctx.root, vault.root, ctx.project?.projectId), query);
  process.stdout.write(JSON.stringify({ query, vault: Boolean(vault.root), hits }, null, 2) + '\n');
}
