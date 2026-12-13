// Cổng duplicate (docs/05 §2.3-4): phát hiện code nhân bản bằng cửa sổ token băm (tương đương jscpd, không cần
// dependency). FAIL khi tỉ lệ dòng trùng của các file đổi > quality.jscpdThreshold (%).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { walkFiles } from '../../util/fsx.mjs';
import { matchAny } from '../../util/glob.mjs';

export const meta = { name: 'duplicate', defaultEnabled: true, modes: ['full'] };

const WINDOW = 40;

export function tokenize(text) {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
  const tokens = [];
  clean.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|`[^`]*`|[^\s\w]/g)) {
      tokens.push({ t: m[0], line: i + 1 });
    }
  });
  return tokens;
}

function windows(tokens) {
  const out = [];
  for (let i = 0; i + WINDOW <= tokens.length; i += 1) {
    const key = crypto
      .createHash('sha1')
      .update(
        tokens
          .slice(i, i + WINDOW)
          .map((x) => x.t)
          .join('\u0001'),
      )
      .digest('hex');
    out.push({ key, from: tokens[i].line, to: tokens[i + WINDOW - 1].line });
  }
  return out;
}

export function duplicationReport(files) {
  const index = new Map();
  const perFile = new Map();
  for (const f of files) {
    const wins = windows(tokenize(f.text));
    perFile.set(f.path, { wins, total: f.text.split('\n').length, dupLines: new Set() });
    for (const w of wins) {
      if (!index.has(w.key)) index.set(w.key, []);
      index.get(w.key).push({ path: f.path, w });
    }
  }
  for (const hits of index.values()) {
    const distinct = new Set(hits.map((h) => `${h.path}:${h.w.from}`));
    if (distinct.size < 2) continue;
    for (const h of hits) for (let l = h.w.from; l <= h.w.to; l += 1) perFile.get(h.path).dupLines.add(l);
  }
  return perFile;
}

export async function run(ctx) {
  const threshold = ctx.config.quality?.jscpdThreshold;
  if (threshold === null || threshold === undefined)
    return { status: 'SKIP', details: 'quality.jscpdThreshold = null' };
  const exts = ctx.config.fileTypes?.sourceExt ?? [];
  const roots = ctx.config.sourceRoots?.code ?? [];
  const isCode = (rel) => exts.includes(path.extname(rel)) && !matchAny(rel, ctx.config.exemptions?.testFiles ?? []);
  const changed = new Set(ctx.builderChanged.filter((c) => !c.deleted && isCode(c.path)).map((c) => c.path));
  if (!changed.size) return { status: 'PASS', details: 'không có file code đổi' };
  const all = new Set(changed);
  for (const r of roots) for (const f of walkFiles(path.join(ctx.root, r))) all.add(`${r.replace(/\/$/, '')}/${f}`);
  const files = [...all]
    .filter(isCode)
    .map((p) => ({ path: p, text: safeRead(path.join(ctx.root, p)) }))
    .filter((f) => f.text);
  const report = duplicationReport(files);
  let dup = 0;
  let total = 0;
  const offenders = [];
  for (const p of changed) {
    const r = report.get(p);
    if (!r) continue;
    dup += r.dupLines.size;
    total += r.total;
    if (r.dupLines.size) offenders.push(`${p}: ${r.dupLines.size}/${r.total} dòng trùng`);
  }
  const pct = total ? (dup / total) * 100 : 0;
  const details = `${pct.toFixed(1)}% dòng trùng (ngưỡng ${threshold}%)`;
  return pct > threshold ? { status: 'FAIL', details, tail: offenders.join('\n') } : { status: 'PASS', details };
}

function safeRead(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}
