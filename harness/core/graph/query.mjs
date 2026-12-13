// Truy vấn Knowledge Graph (CLI `haness graph`, MCP `graph_query`).
import { readJson } from '../util/fsx.mjs';
import { HarnessError } from '../util/cli.mjs';
import { graphFile, buildGraph } from './build.mjs';

export async function loadGraph(root, config, { rebuild = false, env } = {}) {
  const cached = rebuild ? null : readJson(graphFile(root), null);
  return cached ?? buildGraph(root, config, env);
}

const importersOf = (g, file) => g.edges.filter((e) => e.to === file).map((e) => e.from);

/** Bao đóng ngược: mọi file (trực tiếp/bắc cầu) phụ thuộc `file`, và test trong số đó. */
export function impactOf(g, file) {
  const seen = new Set();
  const queue = [file];
  while (queue.length) {
    for (const from of importersOf(g, queue.shift())) {
      if (seen.has(from) || from === file) continue;
      seen.add(from);
      queue.push(from);
    }
  }
  const affected = [...seen].sort();
  return { file, affected, tests: affected.filter((f) => g.files[f]?.test) };
}

export const QUERIES = {
  symbol(g, name) {
    const defs = [];
    for (const [file, f] of Object.entries(g.files)) {
      for (const s of f.symbols) if (s.name === name) defs.push({ file, line: s.line, kind: s.kind });
    }
    return { name, definitions: defs, usedBy: [...new Set(defs.flatMap((d) => importersOf(g, d.file)))].sort() };
  },
  deps(g, file) {
    const f = g.files[file];
    if (!f) throw new HarnessError('GRAPH_UNKNOWN_FILE', `Không có trong graph: ${file}`);
    return { file, imports: f.imports };
  },
  rdeps(g, file) {
    return { file, importers: importersOf(g, file).sort() };
  },
  impact: impactOf,
  module(g, name) {
    const m = g.modules[name];
    if (!m) throw new HarnessError('GRAPH_UNKNOWN_MODULE', `Không có module: ${name}`);
    const files = Object.entries(g.files)
      .filter(([, f]) => f.module === name)
      .map(([file]) => file);
    const usedBy = Object.entries(g.modules)
      .filter(([, x]) => x.dependsOn.includes(name))
      .map(([k]) => k);
    return { name, ...m, files, usedBy };
  },
  hotspots(g, n = '10') {
    const list = Object.entries(g.files)
      .map(([file, f]) => ({ file, ...f.hotspot, lines: f.lines, fanIn: importersOf(g, file).length }))
      .filter((h) => h.commits > 0)
      .sort((a, b) => b.churn * b.commits - a.churn * a.commits || a.file.localeCompare(b.file));
    return { hotspots: list.slice(0, Number(n) || 10) };
  },
  stats(g) {
    return {
      files: Object.keys(g.files).length,
      symbols: Object.values(g.files).reduce((s, f) => s + f.symbols.length, 0),
      edges: g.edges.length,
      modules: Object.keys(g.modules).length,
      builtAt: g.builtAt,
    };
  },
};

export function queryGraph(g, kind, arg) {
  const fn = QUERIES[kind];
  if (!fn)
    throw new HarnessError('GRAPH_QUERY', `Truy vấn không biết: ${kind} (có: ${Object.keys(QUERIES).join(', ')})`);
  if (fn.length > 1 && arg === undefined && kind !== 'hotspots') {
    throw new HarnessError('GRAPH_QUERY', `Truy vấn ${kind} cần tham số`);
  }
  return fn(g, arg);
}
