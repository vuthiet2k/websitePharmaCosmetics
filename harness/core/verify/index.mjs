// verify (docs/05 §2.3): pipeline cổng theo gates.enabled. Exit 0 PASS · 1 FAIL · 3 ENVIRONMENT_BLOCKED.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { exists, writeJson, newRunId, nowIso } from '../util/fsx.mjs';
import { EXIT } from '../util/cli.mjs';
import { loadConfig } from '../config.mjs';
import { buildVerifyContext } from './context.mjs';
import { sessionFiles } from '../rules/session.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HARD_GATES = new Set(['tamper']);

export async function loadGate(name, root) {
  const candidates = [path.join(HERE, 'gates', `${name}.mjs`), path.join(root, 'harness', 'gates', `${name}.mjs`)];
  const file = candidates.find((c) => exists(c));
  if (!file) return null;
  const mod = await import(pathToFileURL(file).href);
  if (!mod.meta || typeof mod.run !== 'function') throw new Error(`Cổng ${name} sai hợp đồng (meta + run)`);
  return mod;
}

export function gateOrder(config, profileSettings = {}) {
  const disabled = new Set([...(config.gates?.disabled ?? []), ...(profileSettings.gatesSkip ?? [])]);
  const extra = profileSettings.gatesExtra ?? [];
  return [...new Set([...(config.gates?.enabled ?? []), ...extra])].filter((g) => !disabled.has(g));
}

function countFindings(gate) {
  if (Array.isArray(gate.violations)) return gate.violations.length;
  if (Array.isArray(gate.findings)) return gate.findings.length;
  return gate.status === 'FAIL' ? 1 : 0;
}

function recordShadowTelemetry(root, report) {
  try {
    const dir = path.join(root, '.agent', 'state');
    fs.mkdirSync(dir, { recursive: true });
    const entry = {
      at: nowIso(),
      runId: report.runId,
      mode: report.mode,
      enforcement: report.enforcement,
      advisoryStatus: report.advisoryStatus,
      advisoryFailures: report.advisoryFailures,
      readiness: report.readiness,
    };
    fs.appendFileSync(path.join(dir, 'shadow-telemetry.jsonl'), `${JSON.stringify(entry)}\n`);
  } catch {
    // Non-fatal: shadow telemetry never breaks verify.
  }
}

/**
 * @param {{root:string, mode?:'fast'|'full', config?:object, env?:object, taskId?:string, profile?:object,
 *   only?:string[], enforcement?:'shadow'|'warn'|'enforce'}} opts
 */
export async function verify(opts) {
  const root = opts.root;
  const mode = opts.mode ?? 'full';
  const config = opts.config ?? loadConfig(root);
  const enforcement = opts.enforcement ?? config.enforcement ?? 'enforce';
  const runId = opts.runId ?? newRunId('V');
  const ctx = buildVerifyContext({
    root,
    config,
    mode,
    env: opts.env ?? {},
    runId,
    taskId: opts.taskId,
    baseCommit: opts.baseCommit,
  });
  ctx.extra = opts.extra ?? {};
  const gates = [];
  for (const name of opts.only ?? gateOrder(config, opts.profile)) {
    const gate = await loadGate(name, root);
    if (!gate) {
      gates.push({ name, status: 'FAIL', details: `Cổng không tồn tại: ${name}` });
      continue;
    }
    if (!gate.meta.modes.includes(mode)) continue;
    let result;
    try {
      result = await gate.run(ctx);
    } catch (err) {
      result = { status: err.exit === EXIT.ENV ? 'ENV' : 'FAIL', details: `${err.code ?? 'ERROR'}: ${err.message}` };
    }
    gates.push({ name, ...result });
    if (result.status === 'ENV') break;
  }
  const status = summarize(gates, enforcement);
  const advisoryFailures = gates.filter((g) => g.status === 'FAIL' && !HARD_GATES.has(g.name)).map((g) => g.name);
  const findingsCount = gates.reduce((sum, g) => sum + countFindings(g), 0);
  const totalRun = gates.filter((g) => g.status !== 'SKIP').length;
  const passCount = gates.filter((g) => g.status === 'PASS').length;
  const report = {
    status,
    mode,
    enforcement,
    runId,
    taskId: ctx.task?.id ?? null,
    baseCommit: ctx.baseCommit,
    changed: ctx.builderChanged.map((c) => c.path),
    gates,
    flaky: gates.filter((g) => g.flaky).map((g) => g.name),
    ...(enforcement !== 'enforce'
      ? {
          advisoryStatus: advisoryFailures.length ? 'FAIL' : 'PASS',
          advisoryFailures,
          readiness: {
            readyForEnforce: advisoryFailures.length === 0 && status === 'PASS',
            passingGates: passCount,
            failingGates: advisoryFailures.length,
            totalGates: totalRun,
            findingsCount,
            passRate: totalRun ? Number((passCount / totalRun).toFixed(3)) : 1,
          },
        }
      : {}),
  };
  writeJson(path.join(sessionFiles(root).dir, `verify-${mode}.json`), report);
  if (enforcement !== 'enforce') recordShadowTelemetry(root, report);
  return report;
}

export function summarize(gates, enforcement = 'enforce') {
  if (gates.some((g) => g.status === 'ENV')) return 'ENVIRONMENT_BLOCKED';
  if (gates.some((g) => g.status === 'FAIL' && (enforcement === 'enforce' || HARD_GATES.has(g.name)))) return 'FAIL';
  return 'PASS';
}

export function exitCodeFor(report) {
  if (report.status === 'PASS') return EXIT.OK;
  return report.status === 'ENVIRONMENT_BLOCKED' ? EXIT.ENV : EXIT.FAIL;
}
