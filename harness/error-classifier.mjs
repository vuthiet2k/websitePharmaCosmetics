// error-classifier.mjs — phân loại lỗi ENVIRONMENT / CODE (docs/05 §2.2). Bảng mặc định + config.errorPatterns.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_PATTERNS = [
  { code: 'PORT_IN_USE', regex: 'EADDRINUSE', kind: 'ENVIRONMENT' },
  { code: 'DISK_FULL', regex: 'ENOSPC', kind: 'ENVIRONMENT' },
  { code: 'TIMEOUT', regex: 'ETIMEDOUT|ESOCKETTIMEDOUT|timed out|TIMEOUT', kind: 'ENVIRONMENT' },
  { code: 'NETWORK', regex: 'ECONNRESET|ENOTFOUND|EAI_AGAIN', kind: 'ENVIRONMENT' },
  { code: 'STALE_CACHE', regex: 'Cannot find module|ERR_MODULE_NOT_FOUND', kind: 'ENVIRONMENT', retryable: true },
  { code: 'PERMISSION', regex: 'EACCES|EPERM', kind: 'ENVIRONMENT' },
  { code: 'VAULT_MISSING', regex: 'VAULT_MISSING', kind: 'ENVIRONMENT' }
];

/** Pattern tuỳ biến của dự án đứng trước bảng mặc định. */
export function classify(text, exitCode, config = {}) {
  const body = String(text ?? '');
  if (exitCode === 0) return { code: 'OK', kind: 'NONE', retryable: false };
  if (exitCode === null) return { code: 'TIMEOUT', kind: 'ENVIRONMENT', retryable: true };
  const patterns = [...(config.errorPatterns ?? []), ...DEFAULT_PATTERNS];
  for (const p of patterns) {
    if (new RegExp(p.regex, 'i').test(body)) {
      const kind = p.kind ?? 'ENVIRONMENT';
      return { code: p.code, kind, retryable: Boolean(p.retryable ?? kind === 'ENVIRONMENT') };
    }
  }
  return { code: 'CODE', kind: 'CODE', retryable: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = fs.readFileSync(0, 'utf8');
  const code = Number(process.argv[2] ?? 1);
  process.stdout.write(JSON.stringify(classify(text, code)) + '\n');
}
