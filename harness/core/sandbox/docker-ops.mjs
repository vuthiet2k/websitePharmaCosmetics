// Docker sandbox image build & readiness check (ADR-0018).
import fs from 'node:fs';
import path from 'node:path';
import { runWithTreeTimeout } from '../proc-utils.mjs';
import { probeDocker } from './docker.mjs';
import { sandboxEnv, sandboxError } from './env.mjs';

export const DEFAULT_SANDBOX_IMAGE = 'haness-sandbox:latest';
const SAFE_TAG = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,127}$/;
const SAFE_PKG = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+(@[a-z0-9._-]+)?$/i;

function clientEnv() {
  const env = sandboxEnv(process.env);
  for (const [key, value] of Object.entries(process.env)) if (key.startsWith('DOCKER_')) env[key] = value;
  return env;
}

export async function checkSandbox({ brainRoot, image = DEFAULT_SANDBOX_IMAGE, exec = runWithTreeTimeout } = {}) {
  const dockerfile = brainRoot ? path.join(brainRoot, 'docker', 'Dockerfile.sandbox') : null;
  const dockerfileExists = Boolean(dockerfile && fs.existsSync(dockerfile));
  const status = await probeDocker(exec);
  if (!status.available) {
    return {
      ok: false,
      available: false,
      liveDocker: false,
      version: null,
      image,
      imageExists: false,
      dockerfileExists,
      canRunContainer: false,
      error: status.error || 'Docker daemon unavailable',
    };
  }
  const inspect = await exec('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], {
    timeoutMs: 10000,
    env: clientEnv(),
  });
  const imageExists = inspect.code === 0;
  let canRunContainer = false;
  let smokeError = null;
  if (imageExists) {
    const smoke = await exec(
      'docker',
      ['run', '--rm', '--network=none', '--read-only', '--cap-drop=ALL', image, 'node', '-v'],
      { timeoutMs: 20000, env: clientEnv() },
    );
    canRunContainer = smoke.code === 0;
    if (!canRunContainer) smokeError = smoke.spawnError ?? smoke.stderr;
  }
  return {
    ok: imageExists && canRunContainer,
    available: true,
    liveDocker: status.liveDocker,
    version: status.version,
    image,
    imageExists,
    dockerfileExists,
    canRunContainer,
    error: smokeError,
  };
}

export async function buildSandbox({
  brainRoot,
  tag = DEFAULT_SANDBOX_IMAGE,
  providerCli = '',
  exec = runWithTreeTimeout,
} = {}) {
  if (!SAFE_TAG.test(tag)) throw sandboxError('SANDBOX_IMAGE', `Invalid sandbox image tag: ${tag}`);
  if (providerCli && !SAFE_PKG.test(providerCli))
    throw sandboxError('SANDBOX_PROVIDER_CLI', `Invalid provider CLI package: ${providerCli}`);
  const dockerfile = path.join(brainRoot, 'docker', 'Dockerfile.sandbox');
  if (!fs.existsSync(dockerfile)) throw sandboxError('DOCKERFILE_MISSING', 'docker/Dockerfile.sandbox not found');
  const status = await probeDocker(exec);
  if (!status.available) throw sandboxError('DOCKER_UNAVAILABLE', 'Docker daemon unavailable');
  const argv = ['build', '-f', dockerfile, '-t', tag];
  if (providerCli) argv.push('--build-arg', `PROVIDER_CLI=${providerCli}`);
  argv.push(brainRoot);
  const built = await exec('docker', argv, { timeoutMs: 300000, env: clientEnv() });
  return {
    ok: built.code === 0,
    tag,
    liveDocker: status.liveDocker,
    code: built.code,
    error: built.code === 0 ? null : (built.spawnError ?? built.stderr),
  };
}
