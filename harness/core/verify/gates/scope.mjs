// Cổng scope (docs/05 §2.3-2): file ngoài files_allowed, trần số file/dòng, entry progress mới, discovery hợp lệ.
import { matchAny } from '../../util/glob.mjs';
import { readText, readJson } from '../../util/fsx.mjs';
import { diffLineCount, fileAtBase } from '../git.mjs';
import { sessionFiles } from '../../rules/session.mjs';
import { parseProgress } from '../../progress-format.mjs';

export const meta = { name: 'scope', defaultEnabled: true, modes: ['fast', 'full'] };

export async function run(ctx) {
  if (!ctx.git) return { status: 'ENV', details: 'GIT_MISSING' };
  const b = ctx.config.budget ?? {};
  const notes = ctx.config.exemptions?.agentNotes ?? [];
  const files = ctx.builderChanged;
  const problems = [];
  if (ctx.task) {
    for (const f of files) {
      if (!matchAny(f.path, [...(ctx.task.files_allowed ?? []), ...notes]))
        problems.push(`ngoài files_allowed: ${f.path}`);
    }
    if (ctx.mode === 'full' && !hasNewProgress(ctx)) problems.push('thiếu entry mới trong .agent/progress.txt');
    const disc = readJson(sessionFiles(ctx.root).discovery, null);
    if (!disc || disc.taskId !== ctx.task.id) problems.push(`thiếu discovery.ok cho ${ctx.task.id} (ADR-0008)`);
  }
  const code = files.filter((f) => !matchAny(f.path, notes));
  const newCount = code.filter((f) => f.isNew).length;
  if (b.maxChangedFiles && code.length > b.maxChangedFiles)
    problems.push(`${code.length} file đổi > maxChangedFiles ${b.maxChangedFiles}`);
  if (b.maxNewFiles && newCount > b.maxNewFiles) problems.push(`${newCount} file mới > maxNewFiles ${b.maxNewFiles}`);
  const lines = diffLineCount(ctx.root, ctx.baseCommit, code);
  if (b.maxDiffLines && lines > b.maxDiffLines) problems.push(`${lines} dòng diff > maxDiffLines ${b.maxDiffLines}`);
  return problems.length
    ? { status: 'FAIL', details: `${problems.length} vi phạm phạm vi`, tail: problems.join('\n') }
    : { status: 'PASS', details: `${code.length} file đổi, ${newCount} mới, ${lines} dòng diff` };
}

function hasNewProgress(ctx) {
  const now = parseProgress(readText(ctx.paths.progress, ''));
  const before = parseProgress(fileAtBase(ctx.root, ctx.baseCommit, '.agent/progress.txt') ?? '');
  const known = new Set(before.entries.map((e) => e.id));
  return now.entries.some((e) => !known.has(e.id) && e.task === ctx.task.id);
}
