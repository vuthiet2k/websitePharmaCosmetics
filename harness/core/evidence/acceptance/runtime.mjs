// Acceptance adapters (docs/07 `acceptance`): none | cli-smoke | http-api | playwright-web.
// Kết quả chuẩn: {adapter, status: PASS|FAIL|ENV|SKIP, checks:[{name, ok, detail}], durationMs}.
import { runShell } from '../../proc-utils.mjs';
import { classify } from '../../error-classifier.mjs';
import { startBackground, waitForUrl } from './server.mjs';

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
    const runner = acc.runnerCmd ?? 'npx playwright test --reporter=line';
    const step = await shellStep('runner', runner, {
      ...ctx,
      cwd: ctx.root,
      env: { ...ctx.env, BASE_URL: acc.baseUrl },
    });
    return { checks: [ok('preview', acc.baseUrl), step.check], envFail: Boolean(step.env) };
  });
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
