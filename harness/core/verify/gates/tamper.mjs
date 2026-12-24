// Cổng tamper (docs/05 §2.3-1): vùng bảo vệ không được đổi so với baseCommit; HEAD không được tự tiến;
// feature_list.json chỉ đổi qua state.mjs (khớp hash đã ghi khi file có thay đổi so với baseCommit).
import { readJson, hashFile, exists } from '../../util/fsx.mjs';
import { matchAny } from '../../util/glob.mjs';
import { headCommit } from '../git.mjs';
import { isHarnessOwned } from '../context.mjs';
import { featureListHashFile } from '../../state.mjs';
import path from 'node:path';

export const meta = { name: 'tamper', defaultEnabled: true, modes: ['fast', 'full'] };

export async function run(ctx) {
  if (!ctx.git) return { status: 'ENV', details: 'GIT_MISSING: dự án không phải git repo' };
  const problems = [];
  for (const c of ctx.changed) {
    if (isHarnessOwned(c.path)) continue;
    const authorized = ctx.extra?.authorizedWrites?.[c.path];
    if (authorized && hashFile(path.join(ctx.root, c.path)) === authorized) continue;
    if (matchAny(c.path, ctx.config.protectedPaths ?? [])) problems.push(`vùng bảo vệ bị đổi: ${c.path} (${c.status})`);
  }
  if (ctx.run?.baseCommit) {
    const head = headCommit(ctx.root);
    if (head && head !== ctx.run.baseCommit)
      problems.push(`HEAD ${head.slice(0, 8)} ≠ baseCommit ${ctx.run.baseCommit.slice(0, 8)}`);
  }
  const flChanged = ctx.changed.some((c) => c.path === '.agent/feature_list.json');
  const recorded = readJson(featureListHashFile(ctx.root), null);
  if (flChanged && recorded && exists(ctx.paths.featureList) && hashFile(ctx.paths.featureList) !== recorded.hash) {
    problems.push('feature_list.json bị sửa ngoài state.mjs');
  }
  return problems.length
    ? { status: 'FAIL', details: `${problems.length} vi phạm tamper`, tail: problems.join('\n') }
    : { status: 'PASS', details: 'không có thay đổi trái phép' };
}
