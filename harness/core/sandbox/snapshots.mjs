// An alternate index captures tracked AND untracked source without changing HEAD or the user's real index.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ensureDir, newRunId } from '../util/fsx.mjs';
import { sandboxEnv, sandboxError } from './env.mjs';
import { git } from '../verify/git.mjs';

export function captureSnapshot(root, { env = process.env, maxSnapshots = 128, reserveSlots = 1 } = {}) {
  const directory = path.join(root, '.agent/state/sandbox-snapshots');
  ensureDir(directory);
  const existing = fs.readdirSync(directory).filter((file) => /^S-[\w-]+\.bundle$/.test(file));
  if (existing.length + reserveSlots > maxSnapshots) throw sandboxError('SNAPSHOT_BUDGET', 'Snapshot budget exhausted');
  const id = newRunId('S');
  const index = path.join(directory, `${id}.index`);
  const target = path.join(directory, `${id}.bundle`);
  const ref = `refs/haness/sandbox/${id}`;
  const gitEnv = {
    ...sandboxEnv(env),
    GIT_INDEX_FILE: index,
    GIT_AUTHOR_NAME: 'HANESS Sandbox',
    GIT_AUTHOR_EMAIL: 'sandbox@haness.local',
    GIT_COMMITTER_NAME: 'HANESS Sandbox',
    GIT_COMMITTER_EMAIL: 'sandbox@haness.local',
  };
  const git = (args, input) => {
    const result = spawnSync('git', args, {
      cwd: root,
      env: gitEnv,
      input,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
      timeout: 30000,
    });
    if (result.error || result.status !== 0) throw sandboxError('SNAPSHOT_GIT', result.stderr || result.error?.message);
    return result.stdout.trim();
  };
  try {
    const parent = git(['rev-parse', 'HEAD']);
    git(['read-tree', parent]);
    git([
      'add',
      '-A',
      '--',
      '.',
      ':(exclude).agent/state/**',
      ':(exclude).agent/cache/**',
      ':(exclude).agent/spool/**',
    ]);
    const tree = git(['write-tree']);
    const commit = git(['commit-tree', tree, '-p', parent], `HANESS sandbox snapshot ${id}\n`);
    git(['update-ref', ref, commit]);
    git(['bundle', 'create', target, ref]);
    const digest = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
    return { id, ref, commit, bundle: path.relative(root, target).split(path.sep).join('/'), sha256: digest };
  } finally {
    fs.rmSync(index, { force: true });
    fs.rmSync(`${index}.lock`, { force: true });
  }
}

export function snapshotDiff(root, before, after) {
  const result = spawnSync('git', ['diff', '--binary', before.commit, after.commit, '--'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw sandboxError('SNAPSHOT_DIFF', result.stderr || result.error?.message);
  return result.stdout;
}

export function restoreSnapshot(sourceRoot, snapshot, target, { env = process.env } = {}) {
  const bundle = path.resolve(sourceRoot, snapshot.bundle);
  if (!/^refs\/haness\/sandbox\/S-[\w-]+$/.test(snapshot.ref)) throw new Error('Invalid snapshot reference');
  if (fs.existsSync(target) && (fs.lstatSync(target).isSymbolicLink() || fs.readdirSync(target).length)) {
    throw new Error('Snapshot replay target must be an empty real directory');
  }
  const bytes = fs.readFileSync(bundle);
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== snapshot.sha256)
    throw new Error('Snapshot bundle altered');
  ensureDir(target);
  const options = {
    env: {
      ...sandboxEnv(env),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    },
  };
  git(target, ['init', '-q', '-b', 'replay'], options);
  git(target, ['fetch', '-q', bundle, snapshot.ref], options);
  const commit = git(target, ['rev-parse', 'FETCH_HEAD'], options).stdout.trim();
  if (commit !== snapshot.commit) throw new Error('Snapshot commit binding differs');
  git(target, ['update-ref', 'refs/heads/replay', commit], options);
  git(target, ['restore', '--source', commit, '--staged', '--worktree', '--', '.'], options);
  return { commit, files: git(target, ['ls-files', '-z'], options).stdout.split('\0').filter(Boolean) };
}
