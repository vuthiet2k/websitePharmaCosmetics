// Registry provider: tên → factory. Thêm provider mới = thêm 1 entry (docs/08 E7, sdk/ contract kit).
import { createCliProvider } from './cli-provider.mjs';
import { claudeCode, geminiCli, codexCli } from './cli-adapters.mjs';
import { createReplayProvider } from './replay.mjs';
import { createHttpProvider } from './http-provider.mjs';

const FACTORIES = {
  'claude-code': (opts) => createCliProvider(claudeCode, opts),
  'gemini-cli': (opts) => createCliProvider(geminiCli, opts),
  'codex-cli': (opts) => createCliProvider(codexCli, opts),
  replay: (opts) => createReplayProvider(opts),
  'anthropic-api': (opts) => createHttpProvider('anthropic-api', opts),
  'openai-api': (opts) => createHttpProvider('openai-api', opts),
  'gemini-api': (opts) => createHttpProvider('gemini-api', opts),
  'openrouter-api': (opts) => createHttpProvider('openrouter-api', opts),
  ollama: (opts) => createHttpProvider('ollama', opts),
};

export function providerNames() {
  return Object.keys(FACTORIES);
}

export function registerProvider(name, factory) {
  if (typeof factory !== 'function') throw new Error('factory phải là hàm');
  FACTORIES[name] = factory;
}

/**
 * @param {string} name claude-code | gemini-cli | codex-cli | replay | (đăng ký thêm)
 * @param {object} [opts]
 */
export function createProvider(name, opts = {}) {
  const factory = FACTORIES[name];
  if (!factory) throw new Error(`Provider không biết: ${name} (có: ${providerNames().join(', ')})`);
  return factory(opts);
}

export { claudeCode, geminiCli, codexCli };
