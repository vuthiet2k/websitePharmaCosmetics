// pre-bash-guard.mjs — PreToolUse(Bash/PowerShell): chặn lệnh cấm. Lỗi nội bộ thì fail-closed (exit 2).
import fs from 'node:fs';
import { loadConfig } from '../../harness/config.mjs';
import { decideBash, formatBashBlock } from '../../harness/guard-bash.mjs';
import { findProjectRoot } from '../../harness/paths.mjs';

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const root = findProjectRoot(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  if (!root) process.exit(0);
  const config = loadConfig(root);
  const res = decideBash(input.tool_input?.command, {
    allowList: config.bashAllow ?? [],
    role: process.env.HARNESS_ROLE ?? 'builder'
  });
  if (res.allow) process.exit(0);
  process.stderr.write(formatBashBlock(res.hits) + '\n');
  process.exit(2);
} catch (err) {
  process.stderr.write(`[HARNESS-INTERNAL] pre-bash-guard: ${err.message}\n`);
  process.exit(2);
}
