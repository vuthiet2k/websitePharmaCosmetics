// The allowlist is applied again at the process boundary; host credentials and startup-code variables never pass.
import fs from 'node:fs';
import path from 'node:path';
import { isInside } from '../util/fsx.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';

const ALLOWED =
  /^(PATH|PATHEXT|SystemRoot|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|LANG|LC_ALL|HOME|USERPROFILE|USER|USERNAME|TERM|CI)$/i;
const CONTROL = /^(HARNESS_ROLE|HARNESS_RUN_ID|HANESS_PROXY_URL|HANESS_PROXY_TOKEN)$/;

export function sandboxEnv(source = process.env, additions = {}) {
  const output = {};
  for (const [key, value] of Object.entries({ ...source, ...additions })) {
    if ((ALLOWED.test(key) || CONTROL.test(key)) && value !== undefined) output[key] = String(value);
  }
  return output;
}

export function worktreeRoot(root) {
  if (!root) throw new HarnessError('SANDBOX_ROOT', 'A task worktree is required');
  const resolved = fs.realpathSync(root);
  if (!fs.statSync(resolved).isDirectory()) throw new HarnessError('SANDBOX_ROOT', 'Worktree must be a directory');
  return resolved;
}

export function sandboxCwd(root, cwd = root) {
  const resolved = fs.realpathSync(path.resolve(cwd));
  if (!isInside(root, resolved))
    throw new HarnessError('SANDBOX_SCOPE', 'Execution must stay inside the task worktree');
  return resolved;
}

export function sandboxError(code, message) {
  return new HarnessError(code, message, { exit: EXIT.ENV });
}

export function sandboxDirectory(root, relative) {
  if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw new Error('Invalid sandbox directory');
  let current = root;
  for (const part of relative.split('/').filter(Boolean)) {
    current = path.join(current, part);
    if (!fs.existsSync(current)) fs.mkdirSync(current);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory() || !isInside(root, fs.realpathSync(current))) {
      throw new Error('Sandbox state directories must be real directories inside the worktree');
    }
  }
  return current;
}
