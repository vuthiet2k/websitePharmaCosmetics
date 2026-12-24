// Tệp phụ trợ trong worktree task: junction node_modules (để vitest chạy cục bộ) và bản sao tệp đính kèm.
// harness-allow G11 — git exclude entries are protocol constants.
import fs from 'node:fs';
import path from 'node:path';

function ensureExcluded(root) {
  try {
    const exclude = path.join(root, '.git', 'info', 'exclude');
    if (!fs.existsSync(path.dirname(exclude))) return;
    const text = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const missing = ['node_modules', '.agent/state/'].filter(
      (entry) => !lines.includes(entry) && !lines.includes(entry.replace(/\/$/, '')) && !lines.includes(`${entry}/`),
    );
    if (missing.length) {
      const prefix = text && !text.endsWith('\n') ? '\n' : '';
      fs.appendFileSync(exclude, `${prefix}${missing.join('\n')}\n`);
    }
  } catch {
    /* không ảnh hưởng nếu không phải git chuẩn */
  }
}

// Gắn junction/symlink node_modules vào worktree để lệnh test/vitest chạy cục bộ, tránh lỗi test:ENV.
export function linkNodeModules(root, dir) {
  ensureExcluded(root);
  const src = path.join(root, 'node_modules');
  const dst = path.join(dir, 'node_modules');
  if (!fs.existsSync(src) || fs.existsSync(dst)) return false;
  try {
    fs.symlinkSync(src, dst, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch {
    return false;
  }
}

export function syncAttachments(root, dir, task) {
  if (!root || !dir || root === dir) return false;
  const list = (task?.attachments ?? [])
    .map((item) => (typeof item === 'string' ? item : item?.path))
    .filter((rel) => typeof rel === 'string' && !path.isAbsolute(rel) && !rel.split(/[\\/]/).includes('..'));
  let copied = false;
  for (const rel of list) {
    const src = path.join(root, rel);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied = true;
  }
  return copied;
}

export function unlinkNodeModules(dir) {
  const dst = path.join(dir, 'node_modules');
  try {
    if (!fs.lstatSync(dst).isSymbolicLink()) return;
    if (process.platform === 'win32') {
      try {
        fs.rmdirSync(dst);
      } catch {
        fs.rmSync(dst, { force: true });
      }
      return;
    }
    fs.unlinkSync(dst);
  } catch {
    /* không phải symlink hoặc đã xoá */
  }
}
