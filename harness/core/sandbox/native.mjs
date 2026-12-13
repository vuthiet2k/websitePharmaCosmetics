// Native fallback bounds process lifetime and environment; it does not claim Docker-level filesystem isolation.
import { runWithTreeTimeout } from '../proc-utils.mjs';
import { sandboxEnv, worktreeRoot, sandboxCwd } from './env.mjs';
import { captureSnapshot, snapshotDiff } from './snapshots.mjs';

export function createNativeSandbox(config) {
  const root = worktreeRoot(config.root);
  let closed = false;
  const active = new Set();
  return {
    driver: 'native',
    root,
    platform: process.platform,
    liveDocker: false,
    async run(command, args = [], options = {}) {
      if (closed) throw new Error('Sandbox already closed');
      const cwd = sandboxCwd(root, options.cwd ?? root);
      const env = sandboxEnv(options.env ?? process.env);
      if (config.proxy)
        Object.assign(env, {
          HANESS_PROXY_URL: config.proxy.url,
          HANESS_PROXY_TOKEN: config.proxy.token,
          ANTHROPIC_BASE_URL: config.proxy.url,
          ANTHROPIC_API_KEY: config.proxy.token,
          OPENAI_BASE_URL: `${config.proxy.url}/v1`,
          OPENAI_API_KEY: config.proxy.token,
        });
      const snapshotOptions = { env, maxSnapshots: config.maxSnapshots ?? 128 };
      const before = captureSnapshot(root, { ...snapshotOptions, reserveSlots: 2 });
      const controller = new AbortController();
      active.add(controller);
      let result;
      try {
        result = await runWithTreeTimeout(command, args, {
          ...options,
          cwd,
          env,
          timeoutMs: options.timeoutMs ?? config.timeoutMs ?? 600000,
          signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
        });
      } finally {
        active.delete(controller);
      }
      const after = captureSnapshot(root, snapshotOptions);
      return {
        ...result,
        sandbox: { driver: 'native', liveDocker: false, before, after, diff: snapshotDiff(root, before, after) },
      };
    },
    async close() {
      closed = true;
      for (const controller of active) controller.abort();
    },
  };
}
