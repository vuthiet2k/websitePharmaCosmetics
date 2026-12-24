// Acceptance adapters (docs/07 `acceptance`): none | cli-smoke | http-api | playwright-web.
// Kết quả chuẩn: {adapter, status: PASS|FAIL|ENV|SKIP, checks:[{name, ok, detail}], durationMs}.
import { runShell } from '../../proc-utils.mjs';
import { classify } from '../../error-classifier.mjs';
import { startBackground, waitForUrl } from './server.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { readJson, walkFiles } from '../../util/fsx.mjs';

const ok = (name, detail) => ({ name, ok: true, detail });
const bad = (name, detail) => ({ name, ok: false, detail });

async function shellStep(name, cmd, { cwd, env, timeoutMs, config }) {
  const r = await runShell(cmd, { cwd, env, timeoutMs });
  if (r.code === 0) return { check: ok(name, cmd), r };
  const c = classify(`${r.stderr}\n${r.stdout}`, r.code, { errorPatterns: config.errorPatterns, timedOut: r.timedOut });
  return {
    check: bad(name, `${cmd} → ${r.code}: ${`${r.stderr}${r.stdout}`.slice(-600)}`),
    r,
    env: c.kind === 'ENVIRONMENT',
  };
}

async function cliSmoke({ root, acc, env, config }) {
  const checks = [];
  for (const [i, c] of (acc.commands ?? []).entries()) {
    const r = await runShell(c.cmd, { cwd: root, env, timeoutMs: c.timeoutMs ?? 60000 });
    const exitOk = r.code === (c.expectExit ?? 0);
    const outOk = !c.expectStdout || new RegExp(c.expectStdout).test(r.stdout);
    const name = c.name ?? `cmd-${i + 1}`;
    checks.push(
      exitOk && outOk ? ok(name, c.cmd) : bad(name, `${c.cmd} → exit ${r.code}; stdout: ${r.stdout.slice(-300)}`),
    );
  }
  return { checks, envFail: false, config };
}

async function withServer(startCmd, url, ctx, body) {
  const proc = startBackground(startCmd, { cwd: ctx.root, env: ctx.env, label: 'acceptance' });
  try {
    const ready = await waitForUrl(url, { timeoutMs: ctx.acc.startTimeoutMs ?? 30000, proc });
    if (!ready.ok) return { checks: [bad('start', ready.detail)], envFail: true };
    return await body();
  } finally {
    proc.stop();
  }
}

async function httpApi(ctx) {
  const { acc } = ctx;
  const base = acc.baseUrl.replace(/\/$/, '');
  return withServer(acc.startCmd, `${base}${acc.healthPath ?? '/'}`, ctx, async () => {
    const checks = [ok('health', `${acc.healthPath ?? '/'} sẵn sàng`)];
    for (const c of acc.contract ?? []) {
      const name = `${c.method ?? 'GET'} ${c.path}`;
      try {
        const res = await fetch(`${base}${c.path}`, {
          method: c.method ?? 'GET',
          headers: c.body ? { 'content-type': 'application/json' } : undefined,
          body: c.body ? JSON.stringify(c.body) : undefined,
          signal: AbortSignal.timeout(c.timeoutMs ?? 5000),
        });
        const text = await res.text();
        const statusOk = res.status === (c.status ?? 200);
        const bodyOk = !c.bodyMatch || new RegExp(c.bodyMatch).test(text);
        checks.push(
          statusOk && bodyOk ? ok(name, `HTTP ${res.status}`) : bad(name, `HTTP ${res.status}: ${text.slice(0, 300)}`),
        );
      } catch (err) {
        checks.push(bad(name, err.message));
      }
    }
    return { checks, envFail: false };
  });
}

// Runner chuẩn hoá: harness build + preview, runner (mặc định Playwright) nhận BASE_URL qua env.
async function playwrightWeb(ctx) {
  const { acc } = ctx;
  return withServer(acc.previewCmd, acc.baseUrl, ctx, async () => {
    const scratch = await fs.mkdtemp(path.join(ctx.env.TEMP || ctx.env.TMPDIR || os.tmpdir(), 'haness-acceptance-'));
    try {
      const output = process.platform === 'win32' ? '%HANESS_PW_OUTPUT%' : '$HANESS_PW_OUTPUT';
      const runner = acc.runnerCmd ?? `npx --no-install playwright test --reporter=line --output "${output}"`;
      const env = { ...ctx.env, BASE_URL: acc.baseUrl, HANESS_PW_OUTPUT: scratch };
      env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE = path.join(scratch, 'last-run.json');
      const step = await shellStep('runner', runner, { ...ctx, cwd: ctx.root, env });
      return { checks: [ok('preview', acc.baseUrl), step.check], envFail: Boolean(step.env) };
    } finally {
      await fs.rm(scratch, { recursive: true, force: true });
    }
  });
}

export function acceptancePreflight(root, config, { studioPort } = {}) {
  const { adapter, config: acc = {} } = config.acceptance ?? {};
  if (!['playwright-web', 'http-api'].includes(adapter)) return [];
  const issues = [];
  const serverField = adapter === 'playwright-web' ? 'previewCmd' : 'startCmd';
  if (!acc[serverField]?.trim()) issues.push(`Thiếu lệnh mở bản xem thử (${serverField}).`);
  const url = URL.canParse(acc.baseUrl) ? new URL(acc.baseUrl) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) issues.push('Cần địa chỉ xem thử HTTP hoặc HTTPS.');
  if (url?.port && Number(url.port) === Number(studioPort)) {
    issues.push('Cổng xem thử trùng với cổng Studio. Hãy chọn cổng khác.');
  }
  const commands = [acc.buildCmd, acc[serverField], acc.runnerCmd, config.commands?.test];
  const scripts = readJson(path.join(root, 'package.json'), {})?.scripts ?? {};
  for (const command of commands) {
    const npmScript = typeof command === 'string' && /^\s*npm(?:\.cmd)?\s+run\s+([\w:-]+)/i.exec(command)?.[1];
    if (npmScript && !scripts[npmScript]) issues.push(`package.json thiếu script "${npmScript}".`);
  }
  if (adapter === 'playwright-web' && !acc.runnerCmd) {
    const resolve = createRequire(path.resolve(root, 'package.json')).resolve;
    try {
      const runner = resolve('@playwright/test/package.json');
      if (!runner.startsWith(path.resolve(root) + path.sep)) issues.push('Chưa cài Playwright trong dự án.');
    } catch {
      issues.push('Chưa cài Playwright trong dự án.');
    }
    const files = walkFiles(root, { skipDirs: ['.git', '.agent', 'node_modules', 'harness'] });
    if (!files.some((file) => /\.(?:spec|test)\.[cm]?[jt]sx?$/i.test(file))) {
      issues.push('Chưa tìm thấy bài kiểm thử. Hãy thêm bài kiểm thử hoặc chọn chế độ xem thử trong cấu hình.');
    }
  }
  return issues;
}

const ADAPTERS = { 'cli-smoke': cliSmoke, 'http-api': httpApi, 'playwright-web': playwrightWeb };

export function acceptanceAdapters() {
  return ['none', ...Object.keys(ADAPTERS)];
}

/** @param {{root:string, config:object, env?:object}} opts */
export async function runAcceptance({ root, config, env = {} }) {
  const started = Date.now();
  const name = config.acceptance?.adapter ?? 'none';
  const acc = config.acceptance?.config ?? {};
  const done = (status, checks, details) => ({
    adapter: name,
    status,
    checks,
    details,
    durationMs: Date.now() - started,
  });
  if (name === 'none' || !name) return done('SKIP', [], 'acceptance.adapter = none');
  const fn = ADAPTERS[name];
  if (!fn) return done('FAIL', [], `adapter acceptance không biết: ${name}`);
  const ctx = { root, acc, config, env: { ...process.env, ...env } };
  if (acc.buildCmd) {
    const b = await shellStep('build', acc.buildCmd, { cwd: root, env: ctx.env, timeoutMs: 600000, config });
    if (!b.check.ok) return done(b.env ? 'ENV' : 'FAIL', [b.check], 'build trước khi chạy thất bại');
  }
  const r = await fn(ctx);
  const failed = r.checks.filter((c) => !c.ok);
  if (r.envFail) return done('ENV', r.checks, failed.map((c) => c.detail).join('; '));
  return done(failed.length ? 'FAIL' : 'PASS', r.checks, `${r.checks.length - failed.length}/${r.checks.length} kiểm`);
}
