// post-read-log.mjs — PostToolUse(Read): ghi nhật ký file đã đọc để đối chiếu Discover-First. Không bao giờ chặn.
import fs from 'node:fs';
import path from 'node:path';
import { findProjectRoot, relPath } from '../../harness/paths.mjs';

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const root = findProjectRoot(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  const file = input.tool_input?.file_path;
  const rel = root && file ? relPath(root, file) : null;
  if (rel) {
    const log = path.join(root, '.agent', 'state', 'session', 'reads.log');
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, `${new Date().toISOString()}\t${input.session_id ?? '-'}\t${rel}\n`);
  }
} catch (err) {
  process.stderr.write(`[post-read-log] bỏ qua: ${err.message}\n`);
}
process.exit(0);
