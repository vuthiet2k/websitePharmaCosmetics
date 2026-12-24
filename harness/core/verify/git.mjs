// Truy vấn git tất định cho verify/committer/orchestrator. Đồng bộ, mảng tham số (không ghép chuỗi shell).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { lineCount } from '../util/fsx.mjs';

export function git(root, args, { input, allowFail = false, env } = {}) {
  const r = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    input,
    env,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) {
    const e = new Error(`GIT_MISSING: ${r.error.message}`);
    e.code = 'GIT_MISSING';
    throw e;
  }
  if (r.status !== 0 && !allowFail) {
    const e = new Error(`git ${args.join(' ')} → ${r.status}: ${r.stderr.trim()}`);
    e.code = 'GIT_FAILED';
    e.stderr = r.stderr;
    throw e;
  }
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export function isGitRepo(root) {
  try {
    return git(root, ['rev-parse', '--is-inside-work-tree'], { allowFail: true }).stdout.trim() === 'true';
  } catch {
    return false;
  }
}

export function headCommit(root) {
  const r = git(root, ['rev-parse', 'HEAD'], { allowFail: true });
  return r.code === 0 ? r.stdout.trim() : null;
}

/**
 * File đổi so với base (mặc định HEAD), gồm cả untracked. Đường dẫn '/', tương đối gốc repo.
 * @returns {Array<{path:string, status:string, isNew:boolean, deleted:boolean}>}
 */
export function changedFiles(root, base = 'HEAD') {
  const out = new Map();
  const hasBase =
    base && git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], { allowFail: true }).code === 0;
  if (hasBase) {
    const diff = git(root, ['diff', '--name-status', '-z', '--no-renames', base, '--'])
      .stdout.split('\0')
      .filter(Boolean);
    for (let i = 0; i < diff.length; i += 2) {
      const status = diff[i];
      out.set(diff[i + 1], { path: diff[i + 1], status, isNew: status === 'A', deleted: status === 'D' });
    }
  }
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).stdout.split('\0').filter(Boolean);
  for (const p of untracked) out.set(p, { path: p, status: '?', isNew: true, deleted: false });
  if (!hasBase) {
    const staged = git(root, ['ls-files', '-z']).stdout.split('\0').filter(Boolean);
    for (const p of staged) if (!out.has(p)) out.set(p, { path: p, status: 'A', isNew: true, deleted: false });
  }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function fileAtBase(root, base, rel) {
  if (!base) return null;
  const r = git(root, ['show', `${base}:${rel}`], { allowFail: true });
  return r.code === 0 ? r.stdout : null;
}

/**
 * Tổng dòng thêm/xoá của đúng các tệp trong `changed` (caller đã lọc tệp harness tự ghi: feature_list, state…).
 * Tệp untracked đếm theo số dòng nội dung.
 */
export function diffLineCount(root, base, changed) {
  let total = 0;
  const wanted = new Set(changed.map((c) => c.path));
  const hasBase = wanted.size > 0 && base && headCommit(root);
  if (hasBase) {
    const num = git(root, ['diff', '--numstat', '-z', '--no-renames', base, '--']).stdout.split('\0');
    for (const rec of num.filter(Boolean)) {
      const [a, d, rel] = rec.split('\t');
      if (wanted.has(rel)) total += (Number(a) || 0) + (Number(d) || 0);
    }
  }
  for (const f of changed.filter((c) => c.status === '?')) {
    try {
      const bytes = fs.readFileSync(path.join(root, f.path));
      if (!bytes.subarray(0, 8000).includes(0)) total += lineCount(bytes.toString('utf8'));
    } catch {
      /* đã xoá */
    }
  }
  return total;
}

export function diffPatch(root, base = 'HEAD') {
  const tracked = git(root, ['diff', '--binary', base, '--'], { allowFail: true }).stdout;
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).stdout.split('\0').filter(Boolean);
  const extra = untracked.map(
    (p) => git(root, ['diff', '--no-index', '--binary', '--', devNull(), p], { allowFail: true }).stdout,
  );
  return [tracked, ...extra].join('');
}

function devNull() {
  return process.platform === 'win32' ? 'NUL' : '/dev/null';
}
