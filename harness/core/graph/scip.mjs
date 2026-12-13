// Optional typed symbol/reference snapshots enrich file/call edges; absent indexes retain the WASM-only graph.
import path from 'node:path';
import fs from 'node:fs';
import { readJson, isInside } from '../util/fsx.mjs';

function relative(file) {
  if (
    typeof file !== 'string' ||
    !file ||
    file.includes('\\') ||
    path.isAbsolute(file) ||
    file.split('/').some((part) => part === '..' || part === '.git')
  )
    throw new Error('Invalid SCIP source path');
  return file;
}

function snapshot(index) {
  const definitions = [];
  const references = [];
  if (Array.isArray(index.documents)) {
    for (const document of index.documents) {
      const file = relative(document.relative_path);
      for (const occurrence of document.occurrences ?? []) {
        if (
          !Array.isArray(occurrence.range) ||
          ![3, 4].includes(occurrence.range.length) ||
          occurrence.range.some((n) => !Number.isInteger(n) || n < 0)
        )
          throw new Error('Invalid SCIP range');
        const item = { file, line: occurrence.range[0] + 1, symbol: occurrence.symbol };
        if ((occurrence.symbol_roles ?? 0) & 1) definitions.push(item);
        else references.push(item);
      }
    }
  } else if (Array.isArray(index.symbols) && Array.isArray(index.references)) {
    for (const item of index.symbols) definitions.push({ ...item, file: relative(item.file) });
    for (const item of index.references) references.push({ ...item, file: relative(item.file) });
  } else throw new Error('Expected SCIP JSON documents or an LSP symbol/reference snapshot');
  if (definitions.length + references.length > 100000) throw new Error('SCIP occurrence budget exceeded');
  for (const item of [...definitions, ...references]) {
    if (typeof item.symbol !== 'string' || !item.symbol || !Number.isInteger(item.line) || item.line < 1)
      throw new Error('Invalid typed symbol occurrence');
  }
  return { definitions, references };
}

function declaration(graph, file, line, name) {
  return (graph.files[file]?.symbols ?? [])
    .filter((s) => s.line <= line && (s.endLine ?? s.line) >= line && (!name || s.name === name))
    .sort((a, b) => b.line - a.line)[0];
}

export function enrichScip(graph, index) {
  const { definitions, references } = snapshot(index);
  const targets = new Map();
  for (const item of definitions) {
    const symbol = declaration(graph, item.file, item.line, item.name);
    if (symbol) {
      targets.set(item.symbol, { ...item, name: symbol.name });
      symbol.scipSymbol = item.symbol;
    }
  }
  const edges = new Set(graph.edges.map((e) => `${e.from}:${e.line}:${e.symbol}:${e.to}`));
  let count = 0;
  for (const item of references) {
    const target = targets.get(item.symbol);
    if (!target || !graph.files[item.file]) continue;
    const key = `${item.file}:${item.line}:${item.symbol}:${target.file}`;
    if (edges.has(key)) continue;
    edges.add(key);
    graph.edges.push({
      from: item.file,
      to: target.file,
      type: false,
      kind: 'call',
      source: 'scip',
      symbol: item.symbol,
      callee: target.name,
      caller: declaration(graph, item.file, item.line)?.name ?? null,
      line: item.line,
      typed: true,
    });
    count += 1;
  }
  return { available: true, definitions: targets.size, references: count, rejected: definitions.length - targets.size };
}

export function loadScip(root, file, graph) {
  if (!file) return { available: false, reason: 'No optional typed index configured' };
  const target = path.resolve(root, relative(file));
  if (!isInside(root, target)) throw new Error('SCIP index outside project');
  if (!fs.existsSync(target)) return { available: false, reason: 'Optional index not present' };
  if (fs.statSync(target).size > 16 * 1024 * 1024) throw new Error('SCIP index exceeds size budget');
  return enrichScip(graph, readJson(target));
}
