// OCI execution has exactly one bind mount and no network; the host Docker client never forwards its environment.
import path from 'node:path';
import crypto from 'node:crypto';
import { runWithTreeTimeout } from '../proc-utils.mjs';
import { sandboxEnv, sandboxCwd, sandboxError, worktreeRoot } from './env.mjs';
import { guardWorktreeMetadata, prepareDockerGit } from './docker-git.mjs';
import { createProxyChannel } from './proxy-channel.mjs';

const IMAGE = 'node:22-bookworm';

function clientEnv() {
  const env = sandboxEnv(process.env);
  for (const [key, value] of Object.entries(process.env)) if (key.startsWith('DOCKER_')) env[key] = value;
  return env;
}

export async function probeDocker(exec = runWithTreeTimeout) {
  const info = await exec('docker', ['info', '--format', '{{.ServerVersion}}'], {
    timeoutMs: 10000,
    env: clientEnv(),
  });
  return {
    available: info.code === 0,
    liveDocker: info.code === 0 && exec === runWithTreeTimeout,
    version: info.code === 0 ? info.stdout.trim() : null,
    error: info.spawnError ?? info.stderr,
  };
}

export function dockerArgs(root, command, args, options = {}) {
  const image = options.image ?? IMAGE;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/.test(image)) throw new Error('Invalid sandbox image');
  const memory = options.memory ?? '512m';
  const cpus = options.cpus ?? 1;
  const pids = options.pidsLimit ?? 128;
  if (
    !/^[1-9][0-9]*[kmgt]?$/i.test(memory) ||
    !Number.isFinite(cpus) ||
    cpus <= 0 ||
    cpus > 64 ||
    !Number.isInteger(pids) ||
    pids < 1 ||
    pids > 4096
  )
    throw new Error('Invalid Docker resource limits');
  const cwd = sandboxCwd(root, options.cwd ?? root);
  const relative = path.relative(root, cwd).split(path.sep).join('/');
  const argv = [
    'run',
    '--rm',
    '--init',
    '--interactive',
    '--name',
    options.name ?? `haness-${crypto.randomUUID()}`,
    '--network=none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=128m',
    '--memory',
    memory,
    '--cpus',
    String(cpus),
    '--pids-limit',
    String(pids),
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true',
    '--mount',
    `type=bind,"src=${root.replaceAll('"', '""')}",dst=/workspace`,
    '--workdir',
    `/workspace${relative ? `/${relative}` : ''}`,
  ];
  const env = sandboxEnv(options.env);
  const safe = /^(CI|LANG|LC_ALL|HARNESS_ROLE|HARNESS_RUN_ID|HANESS_PROXY_URL|HANESS_PROXY_TOKEN)$/;
  for (const [key, value] of Object.entries(env)) if (safe.test(key)) argv.push('--env', `${key}=${value}`);
  for (const value of [
    'HOME=/tmp',
    'TMPDIR=/tmp',
    'GIT_DIR=/workspace/.agent/state/sandbox/git-meta',
    'GIT_WORK_TREE=/workspace',
    'GIT_CONFIG_NOSYSTEM=1',
    'GIT_CONFIG_GLOBAL=/dev/null',
    'GIT_CONFIG_COUNT=1',
    'GIT_CONFIG_KEY_0=safe.directory',
    'GIT_CONFIG_VALUE_0=/workspace',
  ]) {
    argv.push('--env', value);
  }
  const mapped = (value) => {
    if (!path.isAbsolute(value)) return value;
    const rel = path.relative(root, value);
    return !rel.startsWith('..') && !path.isAbsolute(rel) ? `/workspace/${rel.split(path.sep).join('/')}` : value;
  };
  const bin = command === process.execPath ? 'node' : mapped(command);
  if (options.bridge) {
    return [...argv, image, 'node', `/workspace/${options.bridge}/proxy-bridge.mjs`, bin, ...args.map(mapped)];
  }
  return [...argv, image, bin, ...args.map(mapped)];
}

export async function createDockerSandbox(config) {
  const exec = config.exec ?? runWithTreeTimeout;
  const status = await probeDocker(exec);
  if (!status.available) throw sandboxError('DOCKER_UNAVAILABLE', 'Docker daemon unavailable');
  const root = worktreeRoot(config.root);
  const guard = guardWorktreeMetadata(root);
  let closed = false;
  return {
    driver: 'docker',
    root,
    platform: 'linux',
    liveDocker: status.liveDocker,
    async run(command, args = [], options = {}) {
      if (closed) throw new Error('Sandbox already closed');
      guard();
      const metadata = prepareDockerGit(root);
      const name = `haness-${crypto.randomUUID()}`;
      const channel = config.proxy ? createProxyChannel(root, config.proxy) : null;
      const env = { ...options.env };
      if (config.proxy) env.HANESS_PROXY_TOKEN = config.proxy.token;
      const argv = dockerArgs(root, command, args, { ...config, ...options, env, name, bridge: channel?.relative });
      const execOptions = {
        signal: options.signal,
        cwd: config.controlRoot ?? metadata.controlRoot,
        env: clientEnv(),
        input: options.input,
        onStdout: options.onStdout,
        onStderr: options.onStderr,
        pidFile: path.join(config.controlRoot ?? metadata.controlRoot, '.agent/state/sandbox-active-pids.json'),
        timeoutMs: options.timeoutMs ?? config.timeoutMs ?? 600000,
      };
      try {
        const result = await exec('docker', argv, execOptions);
        if (channel?.failure) throw channel.failure;
        return { ...result, sandbox: { driver: 'docker', liveDocker: status.liveDocker, container: name } };
      } finally {
        try {
          await exec('docker', ['rm', '--force', name], {
            ...execOptions,
            signal: undefined,
            input: undefined,
            onStdout: undefined,
            onStderr: undefined,
            timeoutMs: 10000,
          });
        } finally {
          await channel?.close();
          guard();
        }
      }
    },
    async close() {
      closed = true;
    },
  };
}
