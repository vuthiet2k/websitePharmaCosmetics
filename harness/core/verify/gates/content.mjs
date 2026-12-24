// Cổng content (docs/05 §2.3-3): chạy lại G03–G06, G10–G13 trên mọi file đổi — bắt lách hook bằng shell.
import fs from 'node:fs';
import path from 'node:path';
import { checkFile } from '../../rules/index.mjs';
import { fileAtBase } from '../git.mjs';

export const meta = { name: 'content', defaultEnabled: true, modes: ['fast', 'full'] };

function isText(buf) {
  return !buf.subarray(0, 8000).includes(0);
}

export async function run(ctx) {
  const problems = [];
  const warnings = [];
  for (const f of ctx.builderChanged) {
    if (f.deleted) continue;
    const abs = path.join(ctx.root, f.path);
    if (!fs.existsSync(abs)) continue;
    const buf = fs.readFileSync(abs);
    if (!isText(buf)) continue;
    const before = f.isNew ? null : fileAtBase(ctx.root, ctx.baseCommit, f.path);
    const r = await checkFile(
      { root: ctx.root, filePath: f.path, before, after: buf.toString('utf8') },
      { config: ctx.config, role: 'builder', task: null, env: ctx.env, skip: ['G07', 'G08', 'G09'] },
    );
    for (const v of r.violations) problems.push(`${f.path}${v.line ? `:${v.line}` : ''} [${v.code}] ${v.message}`);
    warnings.push(...r.warnings);
  }
  if (problems.length)
    return { status: 'FAIL', details: `${problems.length} vi phạm nội dung`, tail: problems.join('\n'), warnings };
  if (warnings.length) {
    return {
      status: 'WARN',
      details: `${ctx.builderChanged.length} file kiểm (${warnings.length} cảnh báo style)`,
      tail: warnings.join('\n'),
      warnings,
    };
  }
  return { status: 'PASS', details: `${ctx.builderChanged.length} file kiểm`, warnings };
}
