// The host owns lifecycle and interprets bounded results; it never starts an untrusted acceptance server itself.
import { createSandbox } from './index.mjs';
import { stageRuntime } from './runtime.mjs';
import { sandboxEnv } from './env.mjs';

export async function runSandboxAcceptance({ root, config, env = {} }) {
  const runtime = stageRuntime(root);
  const sandbox = await createSandbox({ ...config.sandbox, root, hostEnv: { ...process.env, ...env } });
  try {
    const result = await sandbox.run(process.execPath, [runtime.entry], {
      cwd: root,
      env: sandboxEnv({ ...process.env, ...env }),
      input: JSON.stringify({ acceptance: config.acceptance, errorPatterns: config.errorPatterns }),
      timeoutMs: (config.budget?.builderTimeoutMin ?? 10) * 60000,
    });
    const line = result.stdout.split('\n').findLast((entry) => entry.startsWith('HANESS_ACCEPTANCE:'));
    if (result.code !== 0 || !line)
      return {
        adapter: config.acceptance.adapter,
        status: result.timedOut || result.spawnError ? 'ENV' : 'FAIL',
        checks: [],
        durationMs: result.durationMs,
        details: result.stderr.slice(-1000) || 'Acceptance worker failed',
        sandbox: result.sandbox,
      };
    return { ...JSON.parse(line.slice('HANESS_ACCEPTANCE:'.length)), sandbox: result.sandbox };
  } finally {
    await sandbox.close();
  }
}
