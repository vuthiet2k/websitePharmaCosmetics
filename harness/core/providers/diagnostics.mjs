// Provider diagnostics return configuration and connection facts without revealing credential values.
import { secretStatus, readSecret } from './secrets.mjs';
import { createHttpProvider } from './http-provider.mjs';
import { runWithTreeTimeout } from '../proc-utils.mjs';
import { cmdQuote } from './cli-provider.mjs';

// harness-allow G11 — provider names and version flags define the supported diagnostics protocol.
const APIS = ['anthropic-api', 'openai-api', 'gemini-api', 'openrouter-api'];
const CLIS = [
  ['claude-code', 'claude', ['--version']],
  ['gemini-cli', 'gemini', ['--version']],
  ['codex-cli', 'codex', ['--version'], ['login', 'status']],
];

export async function providerStatus({ baseUrls = {}, verified = new Map() } = {}) {
  const results = [];
  for (const [name] of CLIS) {
    const probe = await testCli(name);
    results.push({
      name,
      type: 'cli',
      ready: probe.ready,
      version: probe.version ?? null,
      detail: probe.message,
      fixHint: probe.fixHint,
    });
  }
  for (const name of APIS) {
    const credential = secretStatus(name);
    const check = verified.get(name);
    results.push({
      name,
      type: 'api',
      ready: Boolean(check?.ready && Date.now() - check.at < 5 * 60 * 1000),
      configured: credential.configured,
      suffix: credential.suffix,
      detail: credential.configured
        ? `Đã lưu khóa kết thúc bằng ${credential.suffix}; chưa kiểm tra endpoint.`
        : 'Chưa cấu hình khóa API.',
    });
  }
  results.push(await probeOllama(baseUrls.ollama));
  return results;
}

export async function testProvider(name, options = {}) {
  if (![...APIS, 'ollama'].includes(name)) return testCli(name, options);
  const base = options.baseUrl ?? (name === 'ollama' ? 'http://127.0.0.1:11434' : null);
  if (name === 'ollama') {
    const url = new URL('/api/tags', base);
    const started = Date.now();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok)
        return {
          name,
          ready: false,
          latencyMs: Date.now() - started,
          message: `Ollama trả HTTP ${response.status}.`,
          fixHint: 'Kiểm tra địa chỉ dịch vụ Ollama.',
        };
      const data = await response.json();
      return {
        name,
        ready: true,
        latencyMs: Date.now() - started,
        models: (data.models ?? []).map((model) => model.name),
        message: 'Ollama đã kết nối.',
      };
    } catch (error) {
      return {
        name,
        ready: false,
        latencyMs: Date.now() - started,
        message: error.message,
        fixHint: 'Khởi động Ollama và xác nhận địa chỉ local.',
      };
    }
  }
  const key = options.apiKey ?? readSecret(name);
  if (!key)
    return {
      name,
      ready: false,
      configured: false,
      message: 'Chưa cấu hình khóa API.',
      fixHint: 'Lưu khóa trong Cài đặt AI rồi kiểm tra lại.',
    };
  const started = Date.now();
  try {
    await createHttpProvider(name, { ...options, apiKey: key }).run({
      prompt: 'Reply with exactly: HANESS_OK',
      budget: { timeoutMs: 12000 },
    });
    return {
      name,
      ready: true,
      configured: true,
      latencyMs: Date.now() - started,
      message: 'Đã xác thực thành công với dịch vụ AI.',
    };
  } catch (error) {
    return {
      name,
      ready: false,
      configured: true,
      latencyMs: Date.now() - started,
      message: error.message,
      code: error.code,
      fixHint: error.fixHint ?? 'Kiểm tra quyền khóa, model và địa chỉ dịch vụ.',
    };
  }
}

async function testCli(name, options = {}) {
  const entry = CLIS.find(([provider]) => provider === name);
  if (!entry) return { name, ready: false, message: 'Nhà cung cấp không được hỗ trợ.' };
  const started = Date.now();
  const version = await probeCli(entry[1], entry[2], 5000, options);
  if (version.code !== 0) return cliFailure(name, version, started);
  if (entry[3]) {
    const auth = await probeCli(entry[1], entry[3], 5000, options);
    if (auth.code !== 0) {
      return {
        name,
        ready: false,
        version: output(version),
        latencyMs: Date.now() - started,
        message: 'Đã cài Codex CLI nhưng chưa đăng nhập ChatGPT.',
        fixHint: 'Mở Codex CLI, chọn đăng nhập ChatGPT, rồi bấm Kiểm tra kết nối lại.',
        detail: output(auth).slice(-1000),
      };
    }
  }
  return {
    name,
    ready: true,
    version: output(version),
    latencyMs: Date.now() - started,
    message: name === 'codex-cli' ? 'Codex đã cài và đăng nhập ChatGPT.' : `${entry[1]} đã sẵn sàng.`,
    fixHint: null,
  };
}

function probeCli(binary, args, timeoutMs, options = {}) {
  const windows = (options.platform ?? process.platform) === 'win32';
  const command = windows ? [binary, ...args].map(cmdQuote).join(' ') : binary;
  return (options.executor ?? runWithTreeTimeout)(command, windows ? [] : args, {
    shell: windows,
    timeoutMs,
    maxOutputBytes: 4096,
    label: 'provider-diagnostic',
  });
}

function output(result) {
  return `${result.stdout}${result.stderr}`.trim().slice(0, 160);
}

function cliFailure(name, result, started) {
  const detail = `${result.stderr}\n${result.stdout}`.trim().slice(-1000);
  const incompatible = /not compatible|bad exe|%1 is not a valid win32/i.test(detail);
  return {
    name,
    ready: false,
    latencyMs: Date.now() - started,
    message: incompatible
      ? 'CLI đã cài nhưng không tương thích Windows hoặc kiến trúc máy.'
      : 'Không chạy được CLI trên máy này.',
    fixHint: incompatible
      ? 'Cài lại bản CLI chính thức phù hợp Windows và CPU; không cần cài lại HANESS.'
      : `Cài ${name} hoặc kiểm tra PATH rồi thử lại.`,
    detail,
    exitCode: result.code,
  };
}

async function probeOllama(baseUrl) {
  const result = await testProvider('ollama', { baseUrl });
  return { ...result, type: 'local', detail: result.message };
}
