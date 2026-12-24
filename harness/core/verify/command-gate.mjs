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

export function withLocalBins(root, baseEnv) {
  if (!root) return baseEnv;
  const bins = [];
  let cur = path.resolve(root);
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(cur, 'node_modules', '.bin');
    if (fs.existsSync(candidate) && !bins.includes(candidate)) bins.push(candidate);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (!bins.length) return baseEnv;
  const pathKey = Object.keys(baseEnv).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const existing = baseEnv[pathKey] ?? '';
  const merged = [...bins, ...(existing ? [existing] : [])].join(path.delimiter);
  return { ...baseEnv, [pathKey]: merged };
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
  const rawBase = sandbox?.enabled ? sandboxEnv({ ...process.env, ...ctx.env }) : { ...process.env, ...ctx.env };
  const base = sandbox?.enabled && sandbox.driver !== 'native' ? rawBase : withLocalBins(ctx.root, rawBase);
  return { env: { ...base, ...extra, HARNESS_RUN_ID: ctx.runId ?? '', CI: '1' }, dbFile };
}

// Ngân sách riêng cho test (budget.testTimeoutMin) thắng ngân sách Builder; mặc định 10 phút.
export function commandTimeoutMs(config) {
  const budget = config?.budget ?? {};
  return (budget.testTimeoutMin ?? budget.builderTimeoutMin ?? 10) * 60000;
}

// Retry flaky chỉ cho lượt hẹp (scoped/auto-verify): cả bộ test đỏ mà chạy lại chỉ tốn thêm hàng chục phút.
export function isFullRun(modeLabel) {
  return String(modeLabel ?? '').startsWith('full');
}

async function once(command, ctx, env) {
  const timeoutMs = commandTimeoutMs(ctx.config);
  const pidFile = ctx.paths?.activePids;
  return executeCommand(command, { root: ctx.root, config: ctx.config, env, timeoutMs, pidFile, label: command });
}

/**
 * @param {string} name lint|typecheck|test
 * @param {object} ctx verify context
 * @param {{retryFlaky?: boolean, command?: string, modeLabel?: string}} opts
 *   modeLabel bắt đầu bằng 'full' (vd 'full', 'full (milestone)') ⇒ không retry flaky, đỏ là FAIL ngay.
 */
export async function runCommandGate(name, ctx, { retryFlaky = false, command: override, modeLabel } = {}) {
  const command = override ?? ctx.config.commands?.[name];
  if (command === null || command === undefined || command === '') {
    return { status: 'SKIP', details: `commands.${name} = null` };
  }
  const prefix = modeLabel ? `[${modeLabel}] ` : '';
  const { env, dbFile } = isolatedEnv(ctx);
  try {
    let r = await once(command, ctx, env);
    let flaky = false;
    if (r.code !== 0 && !r.timedOut) {
      const c = classify(`${r.stderr}\n${r.stdout}`, r.code, { errorPatterns: ctx.config.errorPatterns });
      if (c.kind === 'ENVIRONMENT') return envResult(name, c, r, prefix);
      if (retryFlaky && !isFullRun(modeLabel)) {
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
    if (r.timedOut) return envResult(name, { code: 'TIMEOUT', kind: 'ENVIRONMENT' }, r, prefix);
    if (r.code === 0) {
      const suffix = flaky ? ' — FLAKY' : '';
      return { status: 'PASS', details: `${prefix}${command} (${r.durationMs} ms)${suffix}`, flaky };
    }
    const c = classify(`${r.stderr}\n${r.stdout}`, r.code, { errorPatterns: ctx.config.errorPatterns });
    if (c.kind === 'ENVIRONMENT') return envResult(name, c, r, prefix);
    return {
      status: 'FAIL',
      details: `${prefix}${command} → exit ${r.code}`,
      tail: tail(`${r.stdout}\n${r.stderr}`),
      errorCode: 'CODE',
    };
  } finally {
    if (!ctx.config.sandbox?.enabled || ctx.config.sandbox.driver === 'native') fs.rmSync(dbFile, { force: true });
  }
}

function envResult(name, c, r, prefix = '') {
  return {
    status: 'ENV',
    details: `${prefix}${name}: ${c.code}`,
    errorCode: c.code,
    tail: tail(`${r.stdout}\n${r.stderr}`),
  };
}
