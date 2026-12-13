#!/usr/bin/env node
// Hook pre-bash-guard — shim managed do HANESS sinh (docs/05 §1).
// Logic nằm ở harness/core/hooks (một nguồn, không trôi dạt).
// Fail-closed: không nạp được core → exit 2 kèm [HARNESS-INTERNAL] (docs/05 §1).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.CLAUDE_PROJECT_DIR || path.resolve(here, '..', '..');
const candidates = ['harness/core/hooks/runner.mjs', 'core/hooks/runner.mjs'].map((p) => path.join(root, p));
const runner = candidates.find((c) => fs.existsSync(c));
try {
  if (!runner) throw new Error('không tìm thấy harness/core/hooks/runner.mjs');
  const mod = await import(pathToFileURL(runner).href);
  await mod.runHook('pre-bash-guard');
} catch (err) {
  process.stderr.write(`[HARNESS-INTERNAL] pre-bash-guard: ${err.message}\n`);
  process.exit(2);
}
