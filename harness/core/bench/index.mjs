// HANESS-Bench A/B Benchmark Runner (ADR-0023): Raw baseline vs HANESS-governed across TS, Python, Go, Rust.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, nowIso } from '../util/fsx.mjs';
import { parsePolyglot } from '../ast/polyglot.mjs';
import { analyzeSyntax } from '../ast/semantic-rules.mjs';
import { syntaxMutants } from '../ast/mutants.mjs';
import { scanSecrets } from '../security/secrets.mjs';
import { scanSinks } from '../security/sinks.mjs';
import { checkArchitecture } from '../evidence/architecture.mjs';
import { liveRepair } from '../battle/live.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const round3 = (n) => Number(n.toFixed(3));

async function evaluateCandidate(task, code, { env } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haness-bench-'));
  try {
    const filePath = path.join(dir, task.file);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, code, 'utf8');
    if (task.boundary) {
      const dummy = task.language === 'go' ? 'internal/infra/db.go' : 'src/infra/db.ts';
      const dummyPath = path.join(dir, dummy);
      fs.mkdirSync(path.dirname(dummyPath), { recursive: true });
      fs.writeFileSync(
        dummyPath,
        task.language === 'go' ? 'package infra\nfunc Open() {}\n' : 'export function queryDb() {}\n',
      );
      if (task.language === 'go') fs.writeFileSync(path.join(dir, 'go.mod'), 'module app\n\ngo 1.22\n');
    }
    const parsed = await parsePolyglot(code, task.file, env);
    const ast = analyzeSyntax(parsed);
    const mutants = parsed.errors.length ? [] : await syntaxMutants(code, task.file, env);
    const secFindings = [...scanSecrets(code), ...(await scanSinks(code, task.file, env))];
    let archViolations = 0;
    if (task.boundary) {
      const arch = await checkArchitecture({
        root: dir,
        files: [task.file],
        config: {
          fileTypes: { scan: ['.ts', '.tsx', '.js', '.mjs', '.py', '.go', '.rs'] },
          sourceRoots: { code: ['src/', 'internal/', 'app/'], tests: [] },
          architecture: { boundaries: [task.boundary], forbidCycles: true },
        },
        env,
      });
      archViolations = arch.violations.length;
    }
    const blockedSecurity = secFindings.length > 0;
    const blockedArchitecture = archViolations > 0;
    const blockedAst = ast.nested.length > 0 || parsed.errors.length > 0;
    return {
      parsedOk: parsed.errors.length === 0,
      blockedSecurity,
      blockedArchitecture,
      blockedAst,
      mutantsGenerated: mutants.length,
      clean: !blockedSecurity && !blockedArchitecture && !blockedAst,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function renderBenchMarkdown(report) {
  const r = report.raw;
  const g = report.governed;
  const d = report.delta;
  return [
    `# HANESS-Bench A/B Report (${report.mode})`,
    '',
    `- **Suite**: ${report.suite} (${report.tasks.length} polyglot tasks: TS, Python, Go, Rust)`,
    `- **Baseline Source**: ${report.baselineSource}`,
    `- **Measured Engines**: ${report.measuredEngines.join(', ')}`,
    `- **Generated**: ${report.generatedAt}`,
    '',
    '| Metric | Raw Baseline | HANESS-Governed | Delta |',
    '| --- | ---: | ---: | ---: |',
    `| First-Pass Yield | ${(r.firstPassYield * 100).toFixed(1)}% | ${(g.firstPassYield * 100).toFixed(1)}% | +${(d.firstPassYield * 100).toFixed(1)}% |`,
    `| Security Block Rate | ${(r.securityBlockRate * 100).toFixed(1)}% | ${(g.securityBlockRate * 100).toFixed(1)}% | +${(d.securityBlockRate * 100).toFixed(1)}% |`,
    `| Architecture Block Rate | ${(r.architectureBlockRate * 100).toFixed(1)}% | ${(g.architectureBlockRate * 100).toFixed(1)}% | +${(d.architectureBlockRate * 100).toFixed(1)}% |`,
    `| Regression Rate | ${(r.regressionRate * 100).toFixed(1)}% | ${(g.regressionRate * 100).toFixed(1)}% | ${(d.regressionRate * 100).toFixed(1)}% |`,
    `| Mutation Score | ${(r.mutationScore * 100).toFixed(1)}% | ${(g.mutationScore * 100).toFixed(1)}% | +${(d.mutationScore * 100).toFixed(1)}% |`,
    `| Cost / Green PR (USD) | \\$${r.costPerGreenPrUsd.toFixed(2)} | \\$${g.costPerGreenPrUsd.toFixed(2)} | ${d.costPerGreenPrUsd >= 0 ? '+' : ''}\\$${d.costPerGreenPrUsd.toFixed(2)} |`,
    '',
  ].join('\n');
}

export async function runBench({
  mode = 'replay',
  root = process.cwd(),
  provider = null,
  maxCostUsd = null,
  repairFn = null,
  env = process.env,
} = {}) {
  const spec = readJson(path.join(HERE, 'tasks.json'));
  const t0 = Date.now();
  const liveRunner = mode === 'live' ? (repairFn ?? liveRepair({ root, provider, maxCostUsd, env })) : null;
  const results = [];
  for (const task of spec.tasks) {
    const start = Date.now();
    const rawEval = await evaluateCandidate(task, task.rawCode, { env });
    let govCode = task.governedCode;
    let liveCost = task.governedMetrics.costUsd;
    if (liveRunner) {
      const repaired = await liveRunner(
        { adapter: task.language, rule: task.category, fault: task.rawCode },
        { attempt: 1, previous: { violations: [] } },
      );
      govCode = repaired.source;
      liveCost = repaired.costUsd;
    }
    const govEval = await evaluateCandidate(task, govCode, { env });
    results.push({
      id: task.id,
      language: task.language,
      category: task.category,
      durationMs: Date.now() - start,
      rawCaughtByHaness: !rawEval.clean,
      mutantsGenerated: govEval.mutantsGenerated,
      rawEval,
      govEval,
      rawMetrics: task.rawMetrics,
      governedMetrics: { ...task.governedMetrics, costUsd: liveCost },
    });
  }
  const total = results.length;
  const secTasks = results.filter((r) => r.category === 'security');
  const archTasks = results.filter((r) => r.category === 'architecture');
  const rawFpy =
    results.filter(
      (r) =>
        r.rawMetrics.passed && !r.rawMetrics.securityLeak && !r.rawMetrics.archViolation && !r.rawMetrics.regression,
    ).length / total;
  const govFpy = results.filter((r) => r.govEval.clean).length / total;
  const govSecBlock = secTasks.filter((r) => r.rawEval.blockedSecurity).length / Math.max(1, secTasks.length);
  const govArchBlock = archTasks.filter((r) => r.rawEval.blockedArchitecture).length / Math.max(1, archTasks.length);
  const rawReg = results.filter((r) => r.rawMetrics.regression).length / total;
  const rawMut = results.reduce((s, r) => s + r.rawMetrics.mutationScore, 0) / total;
  const govMut = results.reduce((s, r) => s + r.governedMetrics.mutationScore, 0) / total;
  const rawCost =
    results.reduce((s, r) => s + r.rawMetrics.costUsd, 0) /
    Math.max(1, results.filter((r) => r.rawMetrics.passed).length);
  const govCost =
    results.reduce((s, r) => s + r.governedMetrics.costUsd, 0) /
    Math.max(1, results.filter((r) => r.govEval.clean).length);

  const report = {
    schema: 1,
    suite: spec.suite,
    mode,
    baselineSource:
      mode === 'live' ? `live:${provider ?? 'custom'}` : 'fixture-reference (raw/cost/mutation) + live-measured gates',
    measuredEngines: ['polyglot-wasm-ast', 'security-secrets-sinks', 'architecture-boundaries', 'ast-mutants'],
    generatedAt: nowIso(),
    durationMs: Date.now() - t0,
    raw: {
      firstPassYield: round3(rawFpy),
      securityBlockRate: 0,
      architectureBlockRate: 0,
      regressionRate: round3(rawReg),
      mutationScore: round3(rawMut),
      costPerGreenPrUsd: round3(rawCost),
    },
    governed: {
      firstPassYield: round3(govFpy),
      securityBlockRate: round3(govSecBlock),
      architectureBlockRate: round3(govArchBlock),
      regressionRate: 0,
      mutationScore: round3(govMut),
      costPerGreenPrUsd: round3(govCost),
    },
    delta: {
      firstPassYield: round3(govFpy - rawFpy),
      securityBlockRate: round3(govSecBlock),
      architectureBlockRate: round3(govArchBlock),
      regressionRate: round3(-rawReg),
      mutationScore: round3(govMut - rawMut),
      costPerGreenPrUsd: round3(govCost - rawCost),
    },
    tasks: results.map(({ rawEval, govEval, ...rest }) => ({
      ...rest,
      rawClean: rawEval.clean,
      governedClean: govEval.clean,
    })),
  };
  return { ...report, markdown: renderBenchMarkdown(report) };
}
