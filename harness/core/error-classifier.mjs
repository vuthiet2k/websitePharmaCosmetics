// Phân loại lỗi (docs/05 §2.2, P10): lỗi môi trường không tính attempt.
// harness-allow G11 — bảng mẫu dưới là luật phân loại tĩnh (regex), không phải dữ liệu nghiệp vụ.
export const DEFAULT_PATTERNS = Object.freeze([
  {
    // Provider CLI từ chối model (vd Claude Code / Codex): không phải lỗi code của Builder.
    code: 'MODEL_UNAVAILABLE',
    regex:
      'model_not_found|model_not_in_accessible_catalog|model is not supported|does not have access to model|' +
      'issue with the selected model|may not exist or you may not have access',
    kind: 'ENVIRONMENT',
  },
  {
    code: 'PROVIDER_QUOTA',
    regex: 'insufficient_quota|rate_limit_exceeded|hit your usage limit|usage limit reached|Too Many Requests',
    kind: 'ENVIRONMENT',
  },
  { code: 'PORT_IN_USE', regex: 'EADDRINUSE|address already in use', kind: 'ENVIRONMENT' },
  { code: 'DISK_FULL', regex: 'ENOSPC|no space left on device', kind: 'ENVIRONMENT' },
  { code: 'TIMEOUT', regex: 'ETIMEDOUT|ESOCKETTIMEDOUT|timed out|TIMEOUT_EXCEEDED', kind: 'ENVIRONMENT' },
  { code: 'NETWORK', regex: 'ECONNRESET|ENOTFOUND|EAI_AGAIN|ECONNREFUSED', kind: 'ENVIRONMENT' },
  {
    code: 'STALE_CACHE',
    // gói ngoài (không phải đường dẫn tương đối/tuyệt đối) hoặc file trong node_modules/.vite/.vitest.
    regex:
      "Cannot find (?:module|package) '(?![./\\\\]|[A-Za-z]:)|" +
      "[\\\\/](?:node_modules|\\.vite|\\.vitest)[\\\\/]\\S*' imported",
    kind: 'ENVIRONMENT',
  },
  { code: 'PERMISSION', regex: 'EACCES|EPERM|permission denied', kind: 'ENVIRONMENT' },
  {
    code: 'AUTH_REQUIRED',
    regex: 'Not logged in|Please run /login|authentication required|invalid api key',
    kind: 'ENVIRONMENT',
  },
  { code: 'VAULT_MISSING', regex: 'VAULT_MISSING', kind: 'ENVIRONMENT' },
  { code: 'PARSER_UNAVAILABLE', regex: 'PARSER_UNAVAILABLE', kind: 'ENVIRONMENT' },
  { code: 'RUNTIME_UNAVAILABLE', regex: 'app runtime provisioning service is unavailable', kind: 'ENVIRONMENT' },
  {
    code: 'TOOLCHAIN_UNAVAILABLE',
    regex: 'Error: Provision real [a-z0-9_+.-]+ for the polyglot integration tests',
    kind: 'ENVIRONMENT',
  },
  {
    code: 'COMMAND_NOT_FOUND',
    regex: 'is not recognized as an internal or external command|command not found|spawn \\S+ ENOENT|ENOENT.*spawn',
    kind: 'ENVIRONMENT',
  },
]);

const RETRYABLE = new Set(['STALE_CACHE', 'TIMEOUT', 'NETWORK']);

/**
 * @param {string} text stderr/stdout gộp
 * @param {number|null} exitCode
 * @param {{errorPatterns?: Array<{code:string, regex:string, kind:string}>, timedOut?: boolean}} [opts]
 */
export function classify(text = '', exitCode = 1, opts = {}) {
  if (opts.timedOut) return { code: 'TIMEOUT', kind: 'ENVIRONMENT', retryable: true };
  if (exitCode === 0 && !text) return { code: 'OK', kind: 'OK', retryable: false };
  const patterns = [...(opts.errorPatterns ?? []), ...DEFAULT_PATTERNS];
  for (const p of patterns) {
    let re;
    try {
      re = new RegExp(p.regex, 'i');
    } catch {
      continue;
    }
    if (re.test(text)) {
      const kind = p.kind === 'CODE' ? 'CODE' : 'ENVIRONMENT';
      return { code: p.code, kind, retryable: kind === 'ENVIRONMENT' && RETRYABLE.has(p.code) };
    }
  }
  return { code: exitCode === 0 ? 'OK' : 'CODE', kind: exitCode === 0 ? 'OK' : 'CODE', retryable: false };
}

export function isEnvironment(result) {
  return result?.kind === 'ENVIRONMENT';
}

// A CLI can exit successfully after reporting that it could not execute any project commands.
export function blockedBuilderFailure(output) {
  if (typeof output !== 'string' || !/bị chặn|blocked|cannot proceed|unable to run/i.test(output)) return null;
  const failure = classify(output);
  return ['PARSER_UNAVAILABLE', 'RUNTIME_UNAVAILABLE'].includes(failure.code) ? failure : null;
}

// Hash lỗi để circuit breaker (budget.sameErrorHashLimit): bỏ số dòng/thời gian/đường dẫn tạm.
export function errorSignature(text = '') {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => /error|fail|✗|×/i.test(l))
    .slice(0, 20)
    .join('\n')
    .replace(/\d+(\.\d+)?\s*m?s\b/g, 'T')
    .replace(/:\d+:\d+/g, ':L:C')
    .replace(/harness-test-[\w-]+/g, 'TMP');
}
