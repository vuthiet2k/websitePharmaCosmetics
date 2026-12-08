// pre-edit-guard.mjs — PreToolUse(Write/Edit/MultiEdit/NotebookEdit): áp G01–G12. Lỗi nội bộ thì fail-closed.
import fs from 'node:fs';
import { loadConfig } from '../../harness/config.mjs';
import { decideEdit, formatBlock } from '../../harness/guard-edit.mjs';
import { findProjectRoot } from '../../harness/paths.mjs';

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const root = findProjectRoot(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  if (!root) process.exit(0);
  const res = decideEdit({
    root,
    config: loadConfig(root),
    toolName: input.tool_name,
    input: input.tool_input ?? {},
    role: process.env.HARNESS_ROLE ?? 'builder'
  });
  if (res.allow) process.exit(0);
  process.stderr.write(formatBlock(res.violations) + '\n');
  process.exit(2);
} catch (err) {
  process.stderr.write(`[HARNESS-INTERNAL] pre-edit-guard: ${err.message}\n`);
  process.exit(2);
}
