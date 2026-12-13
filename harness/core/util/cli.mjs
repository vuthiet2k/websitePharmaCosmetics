// Quy ước CLI chung (docs/06): JSON 1 dòng ra stdout (--pretty để in đẹp), log người đọc ra stderr.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const EXIT = Object.freeze({
  OK: 0,
  FAIL: 1,
  BLOCK: 2,
  ENV: 3,
  HUMAN: 4,
  INTERNAL: 70,
});

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      args._.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 0) {
      args[a.slice(2, eq)] = a.slice(eq + 1);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else args[key] = true;
  }
  return args;
}

export function emit(result, { pretty = false, stream = process.stdout } = {}) {
  stream.write(`${JSON.stringify(result, null, pretty ? 2 : 0)}\n`);
}

export function log(...parts) {
  process.stderr.write(`${parts.join(' ')}\n`);
}

export function isMain(metaUrl) {
  return Boolean(process.argv[1]) && metaUrl === pathToFileURL(path.resolve(process.argv[1])).href;
}

export class HarnessError extends Error {
  constructor(code, message, { exit = EXIT.FAIL, details } = {}) {
    super(message);
    this.code = code;
    this.exit = exit;
    this.details = details;
  }
}
