// Cổng scope (docs/05 §2.3-2): file ngoài files_allowed, trần số file/dòng, entry progress mới, discovery hợp lệ.
import { matchAny } from '../../util/glob.mjs';
import { readText, readJson } from '../../util/fsx.mjs';
import { diffLineCount, fileAtBase } from '../git.mjs';
import { isHarnessOwned } from '../context.mjs';
import { sessionFiles } from '../../rules/session.mjs';
import { parseProgress } from '../../progress-format.mjs';
import { worktreeBootstrap, isHardLocked } from '../../discipline.mjs';

export const meta = { name: 'scope', defaultEnabled: true, modes: ['fast', 'full'] };

export async function run(ctx) {
  if (!ctx.git) return { status: 'ENV', details: 'GIT_MISSING' };
  const b = ctx.config.budget ?? {};
  const notes = ctx.config.exemptions?.agentNotes ?? [];
  const files = (ctx.builderChanged ?? []).filter((f) => !isHarnessOwned(f.path));
  const problems = [];
  const warnings = [];
  const bootstrap = worktreeBootstrap(ctx.root, ctx.config);
  const softScope = Boolean(bootstrap || ctx.config.verify?.softScopeOutsideAllowed);
  if (softScope) for (const file of files) if (isHardLocked(file.path)) problems.push(`vùng khoá cứng: ${file.path}`);
  if (ctx.task) {
    for (const f of files) {
      if (!matchAny(f.path, [...(ctx.task.files_allowed ?? []), ...notes])) {
        const target = softScope && !isHardLocked(f.path) ? warnings : problems;
        target.push(`ngoài files_allowed: ${f.path}`);
      }
    }
    if (ctx.mode === 'full' && !hasNewProgress(ctx)) warnings.push('thiếu entry mới trong .agent/progress.txt');
    const needDiscovery = ctx.config.rules?.requireDiscoveryFile === true || !ctx.run?.autoDiscovery;
    const disc = readJson(sessionFiles(ctx.root).discovery, null);
    if (needDiscovery && (!disc || disc.taskId !== ctx.task.id))
      problems.push(`thiếu discovery.ok cho ${ctx.task.id} (ADR-0008)`);
  }
  const code = files.filter((f) => !matchAny(f.path, notes));
  const newCount = code.filter((f) => f.isNew).length;
  if (b.maxChangedFiles && code.length > b.maxChangedFiles)
    problems.push(`${code.length} file đổi > maxChangedFiles ${b.maxChangedFiles}`);
  if (b.maxNewFiles && newCount > b.maxNewFiles) problems.push(`${newCount} file mới > maxNewFiles ${b.maxNewFiles}`);
  const lines = diffLineCount(ctx.root, ctx.baseCommit, code);
  if (b.maxDiffLines && lines > b.maxDiffLines) problems.push(`${lines} dòng diff > maxDiffLines ${b.maxDiffLines}`);
  if (problems.length)
    return {
      status: 'FAIL',
      details: `${problems.length} vi phạm phạm vi`,
      tail: [...problems, ...warnings].join('\n'),
    };
  return {
    status: warnings.length ? 'WARN' : 'PASS',
    details: `${code.length} file đổi, ${newCount} mới, ${lines} dòng diff`,
    tail: warnings.join('\n'),
  };
}

function hasNewProgress(ctx) {
  const now = parseProgress(readText(ctx.paths.progress, ''));
  const before = parseProgress(fileAtBase(ctx.root, ctx.baseCommit, '.agent/progress.txt') ?? '');
  const known = new Set(before.entries.map((e) => e.id));
  return now.entries.some((e) => !known.has(e.id) && e.task === ctx.task.id);
}
