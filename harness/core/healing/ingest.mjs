// Incident ingestion resolves only actual graph files/symbols and protected CODEOWNERS; no raw payload is persisted.
import path from 'node:path';
import crypto from 'node:crypto';
import { readJson, writeJson, isInside, nowIso } from '../util/fsx.mjs';
import { loadGraph } from '../graph/query.mjs';
import { loadCodeowners, ownersOf } from '../governance/codeowners.mjs';
import { canonical } from '../evidence/bundle.mjs';
import { normalizeIncident } from './normalize.mjs';

export function incidentFile(root, id) {
  if (!/^H-[a-f0-9]{16}$/.test(id)) throw new Error('Invalid healing incident ID');
  return path.join(root, '.agent/state/healing', `${id}.json`);
}

function sourceFile(root, frame, graph, prefixes) {
  if (typeof frame.filename !== 'string' || frame.filename.length > 4096) return null;
  let file;
  try {
    file = decodeURIComponent(frame.filename).replaceAll('\\', '/');
  } catch {
    return null;
  }
  if (file.includes('/node_modules/') || file.startsWith('node:')) return null;
  file = file.replace(/^(?:app|webpack):\/\/\//, '').replace(/^\.\//, '');
  if (file.startsWith('file:///')) file = file.slice(7);
  for (const prefix of prefixes)
    if (file.startsWith(`${prefix.replace(/\/$/, '')}/`)) {
      file = file.slice(prefix.replace(/\/$/, '').length + 1);
      break;
    }
  if (path.isAbsolute(file)) {
    if (!isInside(root, file)) return null;
    file = path.relative(root, file).split(path.sep).join('/');
  }
  return graph.files[file] ? file : null;
}

function symbolAt(file, frame, graph) {
  const symbols = graph.files[file].symbols;
  const name = String(frame.function ?? '')
    .split(/[.:]/)
    .at(-1);
  if (Number.isInteger(frame.line) && frame.line > 0) {
    return (
      symbols
        .filter((s) => s.line <= frame.line && (s.endLine ?? s.line) >= frame.line)
        .sort((a, b) => b.line - a.line)[0] ?? null
    );
  }
  const named = symbols.filter((s) => s.name === name);
  return named.length === 1 ? named[0] : null;
}

export async function ingestIncident(root, payload, config, { env = process.env } = {}) {
  const encoded = canonical(payload);
  if (Buffer.byteLength(encoded) > 2 * 1024 * 1024) throw new Error('Observability payload budget exceeded');
  const hash = crypto.createHash('sha256').update(encoded).digest('hex');
  const id = `H-${hash.slice(0, 16)}`;
  const prior = readJson(incidentFile(root, id), null);
  if (prior) return prior;
  const normalized = normalizeIncident(payload);
  const graph = await loadGraph(root, config, { rebuild: true, env });
  const ownership = loadCodeowners(root, config.governance?.codeowners);
  const frames = [];
  for (const frame of normalized.frames) {
    const file = sourceFile(root, frame, graph, config.healing?.sourcePrefixes ?? ['/workspace']);
    if (!file) continue;
    const symbol = symbolAt(file, frame, graph);
    if (symbol)
      frames.push({ file, symbol: symbol.name, line: frame.line ?? symbol.line, owners: ownersOf(file, ownership) });
  }
  const files = [...new Set(frames.map((frame) => frame.file))];
  const questions = files.length ? [] : ['Map at least one exception frame to a real project file and symbol.'];
  const incident = {
    schema: 1,
    id,
    createdAt: nowIso(),
    payloadHash: `sha256:${hash}`,
    source: normalized.source,
    message: normalized.message,
    frames,
    uses: files,
    files_allowed: files,
    owners: [...new Set(frames.flatMap((frame) => frame.owners))],
    risk: 'high',
    phase: questions.length ? 'NEEDS_CONTEXT' : 'INGESTED',
    questions,
  };
  writeJson(incidentFile(root, id), incident);
  return incident;
}
