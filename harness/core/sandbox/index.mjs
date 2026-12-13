// A driver is explicit. Native fallback is opt-in and never hides runtime isolation failures.
import { createDockerSandbox } from './docker.mjs';
import { createNativeSandbox } from './native.mjs';
import { sandboxError } from './env.mjs';
import { createHostProxy } from './proxy.mjs';

export function assertSandbox(driver) {
  for (const name of ['run', 'close'])
    if (typeof driver?.[name] !== 'function') throw new Error(`Sandbox missing ${name}`);
  if (!['docker', 'native'].includes(driver.driver) || typeof driver.liveDocker !== 'boolean') {
    throw new Error('Invalid sandbox driver metadata');
  }
  return driver;
}

export async function createSandbox(config) {
  const proxy = config.egress?.enabled
    ? await createHostProxy({
        root: config.controlRoot ?? config.root,
        policy: config.egress,
        env: config.hostEnv ?? process.env,
      })
    : null;
  try {
    const driver = await selectDriver({ ...config, proxy });
    const close = driver.close.bind(driver);
    driver.close = async () => {
      try {
        await close();
      } finally {
        await proxy?.close();
      }
    };
    return driver;
  } catch (error) {
    await proxy?.close();
    throw error;
  }
}

async function selectDriver(config) {
  const driver = config.driver ?? 'docker';
  if (driver === 'native') return assertSandbox(createNativeSandbox(config));
  if (driver !== 'docker') throw sandboxError('SANDBOX_DRIVER', `Unknown sandbox driver: ${driver}`);
  try {
    return assertSandbox(await createDockerSandbox(config));
  } catch (error) {
    if (error.code !== 'DOCKER_UNAVAILABLE' || !config.allowNativeFallback) throw error;
    return assertSandbox({ ...createNativeSandbox(config), fallbackFrom: 'docker', fallbackReason: error.code });
  }
}
