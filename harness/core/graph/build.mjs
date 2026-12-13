// Codebase Knowledge Graph (ADR-0011): file → symbol (export, dòng, loại), cạnh import (AST, đã giải đường dẫn),
// module (biên `graph.modules` hoặc thư mục), hotspot lịch sử git (số commit, churn). Lưu `.agent/state/graph.json`
// (gitignore — dựng lại được); `capabilities.json` (L2, git theo dõi) vẫn là bản tóm tắt tất định.
import fs from 'node:fs';
import path from 'node:path';
import { walkFiles, writeJson, nowIso, lineCount } from '../util/fsx.mjs';
import { matchAny } from '../util/glob.mjs';
import { projectPaths } from '../paths.mjs';
import { parsePolyglot, isPolyglotFile } from '../ast/polyglot.mjs';
import { moduleInfo } from '../ast/module-info.mjs';
import { resolveModules } from '../ast/resolution.mjs';
import { git, isGitRepo } from '../verify/git.mjs';
import { loadScip } from './scip.mjs';

export const GRAPH_SCHEMA = 1;

export function graphFile(root) {
  return path.join(projectPaths(root).state, 'graph.json');
}

function scanRoots(config) {
  const sr = config.sourceRoots ?? {};
  const roots = [...(sr.code ?? []), ...(sr.serviceLayer ?? []), ...(sr.tests ?? [])];
  return [...new Set(roots.filter((r) => r && !/[*?]/.test(r)).map((r) => r.replace(/\/$/, '')))];
}

/** Module của file: luật `graph.modules[{name, include[]}]` đầu tiên khớp, nếu không thì 2 cấp thư mục đầu. */
export function moduleOf(rel, config) {
  const hit = (config.graph?.modules ?? []).find((m) => matchAny(rel, m.include ?? []));
  if (hit) return hit.name;
  const parts = rel.split('/');
  return parts.length > 2 ? parts.slice(0, 2).join('/') : parts[0];
}

/** Hotspot: số commit chạm file + churn (dòng thêm + xoá) trong `graph.hotspotWindow` commit gần nhất. */
export function gitHotspots(root, { window = 500 } = {}) {
  if (!isGitRepo(root)) return {};
  const r = git(root, ['log', `-n${window}`, '--format=@%cI', '--numstat', '--no-renames'], { allowFail: true });
  const out = {};
  let at = null;
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('@')) {
      at = line.slice(1);
      continue;
    }
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m) continue;
    const h = (out[m[3]] ??= { commits: 0, churn: 0, lastChange: at });
    h.commits += 1;
    h.churn += (Number(m[1]) || 0) + (Number(m[2]) || 0);
  }
  return out;
}

export async function buildGraph(root, config, env = process.env) {
  const exts = new Set(config.fileTypes?.scan ?? ['.js', '.mjs', '.ts']);
  const tests = config.sourceRoots?.tests ?? [];
  const files = {};
  for (const r of scanRoots(config)) {
    for (const f of walkFiles(path.join(root, r))) {
      const rel = `${r}/${f}`;
      if (files[rel] || !exts.has(path.extname(f)) || !isPolyglotFile(rel)) continue;
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      const parsed = await parsePolyglot(text, rel, env);
      const { symbols, imports: found } = moduleInfo(parsed);
      const imports = found.flatMap((item) => {
        const targets = resolveModules(root, rel, item.source);
        return (targets.length ? targets : [null]).map((target) => ({
          source: item.source,
          target,
          line: item.line,
          type: !!item.typeOnly,
        }));
      });
      files[rel] = {
        module: moduleOf(rel, config),
        lines: lineCount(text),
        test:
          matchAny(
            rel,
            tests.filter((t) => /[*?]/.test(t)),
          ) || tests.some((t) => rel.startsWith(t)),
        symbols,
        imports,
        language: parsed.language,
        ...(parsed.errors.length ? { parseError: true } : {}),
      };
    }
  }
  const hot = gitHotspots(root, { window: config.graph?.hotspotWindow ?? 500 });
  const edges = [];
  for (const [from, f] of Object.entries(files)) {
    for (const i of f.imports) if (i.target && files[i.target]) edges.push({ from, to: i.target, type: i.type });
  }
  const modules = {};
  const enrichment = loadScip(root, config.graph?.scipFile, { files, edges });
  for (const [rel, f] of Object.entries(files)) {
    const m = (modules[f.module] ??= { files: 0, symbols: 0, dependsOn: new Set() });
    m.files += 1;
    m.symbols += f.symbols.length;
  }
  for (const e of edges) {
    const [a, b] = [files[e.from].module, files[e.to].module];
    if (a !== b) modules[a].dependsOn.add(b);
  }
  const graph = {
    schema: GRAPH_SCHEMA,
    engine: 'web-tree-sitter',
    enrichment,
    builtAt: nowIso(),
    adapter: config.adapter,
    files: Object.fromEntries(
      Object.entries(files)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([rel, f]) => [rel, { ...f, hotspot: hot[rel] ?? { commits: 0, churn: 0, lastChange: null } }]),
    ),
    edges,
    modules: Object.fromEntries(
      Object.entries(modules)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, m]) => [k, { ...m, dependsOn: [...m.dependsOn].sort() }]),
    ),
  };
  writeJson(graphFile(root), graph);
  return graph;
}
