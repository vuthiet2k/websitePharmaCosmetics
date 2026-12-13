// Phân loại lỗi (docs/05 §2.2, P10): lỗi môi trường không tính attempt.
export const DEFAULT_PATTERNS = Object.freeze([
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
  { code: 'VAULT_MISSING', regex: 'VAULT_MISSING', kind: 'ENVIRONMENT' },
  { code: 'PARSER_UNAVAILABLE', regex: 'PARSER_UNAVAILABLE', kind: 'ENVIRONMENT' },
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
