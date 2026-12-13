// Every provider role crosses the same sandbox boundary; in-process providers cannot silently bypass isolation.
import { createSandbox } from '../sandbox/index.mjs';
import { sandboxEnv, sandboxError } from '../sandbox/env.mjs';
import { getTask } from '../state.mjs';
import { buildPrompt } from './prompts.mjs';

export async function executeProvider(oc, provider, request) {
  const policy = oc.config.sandbox;
  if (!policy?.enabled) return provider.run(request);
  if (provider.kind !== 'cli') throw sandboxError('SANDBOX_PROVIDER', 'Sandbox requires a CLI provider');
  oc.sandboxes ??= new Map();
  if (!oc.sandboxes.has(request.cwd)) {
    const pending = createSandbox({
      ...policy,
      root: request.cwd,
      controlRoot: oc.root,
      hostEnv: { ...process.env, ...oc.env },
    });
    oc.sandboxes.set(request.cwd, pending);
  }
  const sandbox = await oc.sandboxes.get(request.cwd);
  const result = await provider.run({
    ...request,
    env: sandboxEnv({ ...process.env, ...request.env }),
    inheritEnv: false,
    executionPlatform: sandbox.platform,
    executor: sandbox.run.bind(sandbox),
  });
  if (!result.sandbox) throw new Error('CLI provider did not return sandbox execution evidence');
  return result;
}

export async function closeSandboxes(oc) {
  const results = await Promise.allSettled(
    [...(oc.sandboxes?.values() ?? [])].map(async (pending) => {
      const sandbox = await pending;
      await sandbox.close();
    }),
  );
  oc.sandboxes?.clear();
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
}

export async function callProvider(oc, provider, role, task, wt, extra = {}) {
  const fresh = getTask(oc.root, task.id);
  const prompt = buildPrompt(role, {
    root: wt.dir,
    task: fresh,
    attempt: fresh.attempts,
    rework: fresh.rework,
    ...extra,
  });
  const result = await executeProvider(oc, provider, {
    role,
    task: fresh,
    attempt: fresh.attempts,
    cwd: wt.dir,
    prompt,
    env: oc.env,
    candidate: wt.candidate,
  });
  oc.emit({
    type: 'provider',
    taskId: task.id,
    role,
    provider: result.provider,
    model: result.model,
    usage: result.usage,
    durationMs: result.durationMs,
    exitCode: result.exitCode,
    failure: result.failure,
    sandbox: result.sandbox ? { driver: result.sandbox.driver, liveDocker: result.sandbox.liveDocker } : undefined,
    blocked: (result.events ?? [])
      .filter((e) => e.type === 'blocked')
      .map((e) => `${e.file}: ${e.reason}`.slice(0, 400)),
  });
  return result;
}
