// Project commands share the same driver as Builder execution. Host static analysis never executes project code.
import { createSandbox } from './index.mjs';
import { runShell } from '../proc-utils.mjs';
import { sandboxEnv } from './env.mjs';

export async function executeCommand(command, { root, config = {}, env = {}, ...options }) {
  if (!config.sandbox?.enabled) return runShell(command, { cwd: root, env: { ...process.env, ...env }, ...options });
  const sandbox = await createSandbox({
    ...config.sandbox,
    root,
    hostEnv: { ...process.env, ...env },
  });
  try {
    const common = { ...options, cwd: root, env: sandboxEnv({ ...process.env, ...env }) };
    if (sandbox.platform === 'win32') return await sandbox.run(command, [], { ...common, shell: true });
    return await sandbox.run('/bin/sh', ['-c', command], { ...common, shell: false });
  } finally {
    await sandbox.close();
  }
}
