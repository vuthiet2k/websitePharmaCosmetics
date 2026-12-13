// Chạy commands.* của dự án (lint/typecheck/test) với env cô lập, phân loại lỗi, retry flaky 1 lần cho test.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { executeCommand } from '../sandbox/execute.mjs';
import { sandboxEnv } from '../sandbox/env.mjs';
import { classify } from '../error-classifier.mjs';
import { appendLine, nowIso } from '../util/fsx.mjs';

export function tail(text, n = 40) {
  return text.replace(/\r/g, '').trimEnd().split('\n').slice(-n).join('\n');
}

// {{TMP_DB}} → os.tmpdir()/harness-test-<runId>.db (docs/05 §2.3-6). DB bị xoá sau khi chạy.
export function isolatedEnv(ctx) {
  const sandbox = ctx.config.sandbox;
  const tempRoot = sandbox?.enabled && sandbox.driver !== 'native' ? '/tmp' : os.tmpdir();
  const join = sandbox?.enabled && sandbox.driver !== 'native' ? path.posix.join : path.join;
  const dbFile = join(tempRoot, `harness-test-${ctx.runId ?? process.pid}.db`);
  const extra = {};
  for (const [k, v] of Object.entries(ctx.config.commands?.testEnv ?? {})) {
    extra[k] = String(v).replaceAll('{{TMP_DB}}', dbFile.split('\\').join('/'));
  }
  const base = sandbox?.enabled ? sandboxEnv({ ...process.env, ...ctx.env }) : { ...process.env, ...ctx.env };
  return { env: { ...base, ...extra, HARNESS_RUN_ID: ctx.runId ?? '', CI: '1' }, dbFile };
}

async function once(command, ctx, env) {
  const timeoutMs = (ctx.config.budget?.builderTimeoutMin ?? 10) * 60000;
  const pidFile = ctx.paths?.activePids;
  return executeCommand(command, { root: ctx.root, config: ctx.config, env, timeoutMs, pidFile, label: command });
}

/**
 * @param {string} name lint|typecheck|test
 * @param {object} ctx verify context
 * @param {{retryFlaky?: boolean}} opts
 */
export async function runCommandGate(name, ctx, { retryFlaky = false } = {}) {
  const command = ctx.config.commands?.[name];
  if (command === null || command === undefined || command === '') {
    return { status: 'SKIP', details: `commands.${name} = null` };
  }
  const { env, dbFile } = isolatedEnv(ctx);
  try {
    let r = await once(command, ctx, env);
    let flaky = false;
    if (r.code !== 0 && !r.timedOut) {
      const c = classify(`${r.stderr}\n${r.stdout}`, r.code, { errorPatterns: ctx.config.errorPatterns });
      if (c.kind === 'ENVIRONMENT') return envResult(name, c, r);
      if (retryFlaky) {
        const second = await once(command, ctx, env);
        if (second.code === 0) {
          flaky = true;
          appendLine(
            path.join(ctx.paths.state, 'flaky.log'),
            `${nowIso()} | ${ctx.task?.id ?? '-'} | ${name} | ${command}`,
          );
        }
        r = second;
      }
    }
    if (r.timedOut) return envResult(name, { code: 'TIMEOUT', kind: 'ENVIRONMENT' }, r);
    if (r.code === 0)
      return { status: 'PASS', details: `${command} (${r.durationMs} ms)${flaky ? ' — FLAKY' : ''}`, flaky };
    const c = classify(`${r.stderr}\n${r.stdout}`, r.code, { errorPatterns: ctx.config.errorPatterns });
    if (c.kind === 'ENVIRONMENT') return envResult(name, c, r);
    return {
      status: 'FAIL',
      details: `${command} → exit ${r.code}`,
      tail: tail(`${r.stdout}\n${r.stderr}`),
      errorCode: 'CODE',
    };
  } finally {
    if (!ctx.config.sandbox?.enabled || ctx.config.sandbox.driver === 'native') fs.rmSync(dbFile, { force: true });
  }
}

function envResult(name, c, r) {
  return { status: 'ENV', details: `${name}: ${c.code}`, errorCode: c.code, tail: tail(`${r.stdout}\n${r.stderr}`) };
}
