// Architecture Fitness Check: đồ thị import (AST) của file nguồn đã đổi so với luật biên
// `architecture.boundaries[] = {from: glob, disallow: [glob], message?}` và `architecture.forbidCycles`.
import fs from 'node:fs';
import path from 'node:path';
import { matchAny } from '../util/glob.mjs';
import { parsePolyglot, isPolyglotFile } from '../ast/polyglot.mjs';
import { moduleInfo } from '../ast/module-info.mjs';
import { resolveModules } from '../ast/resolution.mjs';

/** Giải import tương đối thành đường dẫn tương đối gốc dự án ('/'); import gói ngoài → null. */
export function resolveImport(root, fromRel, source) {
  return resolveModules(root, fromRel, source)[0] ?? null;
}

export async function importsOf(root, rel, env) {
  if (!isPolyglotFile(rel) || !fs.existsSync(path.join(root, rel))) return [];
  const parsed = await parsePolyglot(fs.readFileSync(path.join(root, rel), 'utf8'), rel, env);
  if (parsed.errors.length) throw new Error(parsed.errors.join('; '));
  return moduleInfo(parsed)
    .imports.filter((item) => !item.typeOnly)
    .flatMap((item) => {
      const targets = resolveModules(root, rel, item.source);
      return (targets.length ? targets : [null]).map((target) => ({ source: item.source, target, line: item.line }));
    });
}

function findCycle(graph, start) {
  const stack = [[start, [start]]];
  const seen = new Set();
  while (stack.length) {
    const [node, trail] = stack.pop();
    for (const next of graph.get(node) ?? []) {
      if (next === start) return [...trail, start];
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push([next, [...trail, next]]);
    }
  }
  return null;
}

/**
 * @param {{root:string, config:object, files:string[], env?:object}} opts files = file đã đổi (tương đối)
 * @returns {Promise<{status:'PASS'|'FAIL'|'SKIP', violations:object[], edges:number}>}
 */
export async function checkArchitecture({ root, config, files, env }) {
  const rules = config.architecture ?? {};
  const boundaries = rules.boundaries ?? [];
  if (!boundaries.length && !rules.forbidCycles) return { status: 'SKIP', violations: [], edges: 0 };
  const violations = [];
  const graph = new Map();
  let edges = 0;
  const queue = files.filter((f) => isPolyglotFile(f));
  const visited = new Set();
  while (queue.length) {
    const rel = queue.shift();
    if (visited.has(rel)) continue;
    visited.add(rel);
    const imps = await importsOf(root, rel, env);
    graph.set(rel, imps.map((i) => i.target).filter(Boolean));
    edges += imps.length;
    for (const imp of imps) {
      if (rules.forbidCycles && imp.target && fs.existsSync(path.join(root, imp.target))) queue.push(imp.target);
      if (!files.includes(rel)) continue;
      for (const b of boundaries) {
        if (!matchAny(rel, [b.from])) continue;
        const target = imp.target ?? imp.source;
        if (matchAny(target, b.disallow ?? [])) {
          violations.push({
            file: rel,
            line: imp.line,
            import: imp.source,
            rule: b.from,
            message: b.message ?? `${rel} không được import ${target} (biên ${b.from})`,
          });
        }
      }
    }
  }
  if (rules.forbidCycles) {
    for (const f of files) {
      const cycle = graph.has(f) ? findCycle(graph, f) : null;
      if (cycle) violations.push({ file: f, message: `vòng import: ${cycle.join(' → ')}` });
    }
  }
  return { status: violations.length ? 'FAIL' : 'PASS', violations, edges };
}
