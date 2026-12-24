// Sổ worktree đang hoạt động của từng task (control plane): tiếp tục đúng worktree sau khi người duyệt/khởi động lại.
import fs from 'node:fs';
import path from 'node:path';
import { withLock } from '../util/mutex.mjs';

const activeFile = (root) => path.join(root, '.agent', 'state', 'worktrees.json');

export function loadActive(root, taskId) {
  try {
    const all = JSON.parse(fs.readFileSync(activeFile(root), 'utf8'));
    const info = all[taskId];
    if (!info) return null;
    const dir = path.join(root, info.dir);
    return fs.existsSync(path.join(dir, '.git')) ? { ...info, dir } : null;
  } catch {
    return null;
  }
}

export function saveActive(root, taskId, info) {
  const file = activeFile(root);
  return withLock(`${file}.lock`, () => {
    let all = {};
    try {
      all = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      all = {};
    }
    if (info) all[taskId] = { ...info, dir: path.relative(root, info.dir).split(path.sep).join('/') };
    else delete all[taskId];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
  });
}
