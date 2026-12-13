// Linked worktree metadata stays on the host. A disposable bare copy makes git usable inside the single mount.
import fs from 'node:fs';
import path from 'node:path';
import { git } from '../verify/git.mjs';
import { isInside } from '../util/fsx.mjs';
import { sandboxEnv, sandboxDirectory, sandboxError } from './env.mjs';
import { HarnessError } from '../util/cli.mjs';

export function guardWorktreeMetadata(root) {
  const pointer = path.join(root, '.git');
  const stat = fs.lstatSync(pointer);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw sandboxError(
      'SANDBOX_LINKED_ROOT',
      'Docker requires a linked task worktree; the host Git directory is never mounted',
    );
  }
  const expected = fs.readFileSync(pointer);
  return () => {
    const actual = fs.lstatSync(pointer, { throwIfNoEntry: false });
    if (actual?.isFile() && !actual.isSymbolicLink() && fs.readFileSync(pointer).equals(expected)) return;
    if (actual?.isSymbolicLink()) fs.unlinkSync(pointer);
    else if (actual?.isDirectory()) {
      const resolved = fs.realpathSync(pointer);
      if (!isInside(root, resolved) || resolved === root) throw new Error('Unsafe metadata repair target');
      fs.rmSync(resolved, { recursive: true, force: true });
    } else if (actual) fs.unlinkSync(pointer);
    fs.writeFileSync(pointer, expected, { flag: 'wx' });
    throw new HarnessError('SANDBOX_TAMPER', 'Container altered its Git control-plane pointer');
  };
}

export function prepareDockerGit(root) {
  const directory = sandboxDirectory(root, '.agent/state/sandbox');
  const bundle = path.join(directory, 'base.bundle');
  const metadata = path.join(directory, 'git-meta');
  if (fs.existsSync(metadata)) {
    const resolved = fs.realpathSync(metadata);
    if (!isInside(root, resolved) || fs.lstatSync(metadata).isSymbolicLink())
      throw new Error('Unsafe Git metadata path');
    fs.rmSync(resolved, { recursive: true, force: true });
  }
  const env = {
    ...sandboxEnv(process.env),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  };
  git(root, ['bundle', 'create', bundle, 'HEAD'], { env });
  git(root, ['clone', '--bare', '--no-hardlinks', '-q', bundle, metadata], { env });
  git(root, ['read-tree', 'HEAD'], { env: { ...env, GIT_DIR: metadata, GIT_WORK_TREE: root } });
  const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], { env }).stdout.trim();
  return { controlRoot: path.dirname(common) };
}
