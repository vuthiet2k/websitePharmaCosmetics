// Ngữ cảnh chung cho lệnh CLI: định vị brain của chính CLI, PROJECT_ROOT, config.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readText } from '../util/fsx.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { findProjectRoot, isBrain, resolveBrain } from '../paths.mjs';
import { loadConfig } from '../config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function cliBrainRoot(env = process.env) {
  const own = path.resolve(HERE, '..', '..');
  if (isBrain(own)) return own;
  return resolveBrain({ env });
}

export function cliVersion() {
  const own = path.resolve(HERE, '..', '..');
  if (isBrain(own)) return readText(path.join(own, 'VERSION')).trim();
  try {
    return JSON.parse(readText(path.join(own, '..', '.agent', 'harness.lock.json'))).specVersion;
  } catch {
    return 'vendored';
  }
}

export function makeContext({ cwd = process.cwd(), env = process.env, args = {} } = {}) {
  const ctx = { cwd: path.resolve(args.root ?? cwd), env, args };
  ctx.brainRoot = () => {
    const b = cliBrainRoot(env);
    if (!b)
      throw new HarnessError(
        'BRAIN_MISSING',
        'Không định vị được brain: đặt HANESS_HOME hoặc machine.json.hanessHome',
        { exit: EXIT.ENV },
      );
    return b;
  };
  ctx.projectRoot = () => {
    const r = findProjectRoot(ctx.cwd, args.root ? {} : env);
    if (!r)
      throw new HarnessError('NOT_A_PROJECT', `Không tìm thấy dự án harness từ ${ctx.cwd} (chạy haness init)`, {
        exit: EXIT.FAIL,
      });
    return r;
  };
  ctx.config = () => loadConfig(ctx.projectRoot());
  return ctx;
}
