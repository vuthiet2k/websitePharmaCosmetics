// Cổng build (full): chạy commands.build của dự án; null → SKIP. Build làm lệch tệp đã theo dõi vốn sạch
// thì khôi phục tệp đó (không đụng thay đổi của Builder) và cảnh báo: sửa nguồn nhưng chưa build lại.
import { runCommandGate } from '../command-gate.mjs';
import { changedFiles, git } from '../git.mjs';

export const meta = { name: 'build', defaultEnabled: true, modes: ['full'] };

const trackedChanges = (root) => changedFiles(root, 'HEAD').filter((c) => c.status !== '?').map((c) => c.path);

export async function run(ctx) {
  if (!ctx.config.commands?.build) return { status: 'SKIP', details: 'commands.build = null' };
  const before = ctx.git ? new Set(trackedChanges(ctx.root)) : null;
  const result = await runCommandGate('build', ctx, { modeLabel: 'full' });
  if (!before) return result;
  const drift = trackedChanges(ctx.root).filter((rel) => !before.has(rel));
  if (!drift.length) return result;
  git(ctx.root, ['checkout', '--', ...drift], { allowFail: true });
  if (result.status !== 'PASS') return result;
  const tail = `build làm lệch ${drift.length} tệp đã theo dõi (chưa build lại?): ${drift.slice(0, 10).join(', ')}`;
  return { ...result, status: 'WARN', tail };
}
