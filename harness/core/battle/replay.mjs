// Offline calibration applies both faulty and repaired edits to the production content rules.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from '../util/fsx.mjs';
import { renderConfig } from '../config.mjs';
import { battleWorkspace, evaluateBattleSource } from './gates.mjs';
import { loadProtocol, validateDoc } from '../schema/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function replayBattle({
  root,
  brainRoot,
  repair,
  maxAttempts = 3,
  scenarios = readJson(path.join(HERE, 'scenarios.json')),
}) {
  if (!scenarios.length) throw new Error('Battle calibration requires at least one scenario');
  const errors = validateDoc(loadProtocol(brainRoot), 'battle-scenarios.schema.json', scenarios);
  if (errors.length) throw new Error(`Invalid battle scenarios: ${errors.join('; ')}`);
  if (new Set(scenarios.map((s) => s.id)).size !== scenarios.length) throw new Error('Duplicate battle scenario id');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    throw new Error('Battle maxAttempts must be an integer from 1 to 10');
  }
  const observations = [];
  for (const scenario of scenarios) {
    const config = renderConfig({ brainRoot, adapter: scenario.adapter, overrides: scenario.overrides ?? {} });
    const workspace = battleWorkspace(root);
    try {
      const evaluate = (source) =>
        evaluateBattleSource({
          root: workspace.root,
          file: scenario.path,
          source,
          config,
          files: scenario.files,
        });
      const faulty = await evaluate(scenario.fault);
      const clean = await evaluate(scenario.clean);
      const recorded = scenario.repairs ?? [scenario.clean];
      const limit = repair ? maxAttempts : Math.min(maxAttempts, recorded.length);
      let repaired;
      let attempts = 0;
      let costUsd = 0;
      let firstPass = false;
      const repairTimings = {};
      for (let attempt = 0; attempt < limit; attempt += 1) {
        const candidate = repair
          ? await repair(scenario, { attempt: attempt + 1, previous: repaired })
          : {
              source: recorded[attempt],
              costUsd: 0,
            };
        if (
          typeof candidate.source !== 'string' ||
          !candidate.source.trim() ||
          !Number.isFinite(candidate.costUsd) ||
          candidate.costUsd < 0
        ) {
          throw new Error('Battle repair requires nonempty source and finite nonnegative costUsd');
        }
        repaired = await evaluate(candidate.source);
        costUsd += candidate.costUsd;
        attempts += 1;
        for (const [name, time] of Object.entries(repaired.timings)) {
          repairTimings[name] = (repairTimings[name] ?? 0) + time;
        }
        const passed = repaired.violations.length === 0 && repaired.warnings.length === 0;
        if (attempt === 0) firstPass = passed;
        if (passed) break;
      }
      observations.push({
        id: scenario.id,
        adapter: scenario.adapter,
        expectedRule: scenario.rule,
        caught: faulty.violations.some((v) => v.code === scenario.rule),
        cleanPassed: clean.violations.length === 0 && clean.warnings.length === 0,
        repairedPassed: repaired.violations.length === 0 && repaired.warnings.length === 0,
        firstPass,
        attempts,
        estimatedCostUsd: costUsd,
        gates: Object.fromEntries(
          Object.keys(faulty.timings).map((name) => [
            name,
            {
              faultMs: faulty.timings[name],
              repairMs: repairTimings[name],
              faultStatus: faulty.statuses[name],
              repairStatus: repaired.statuses[name],
            },
          ]),
        ),
        violations: { faulty: faulty.violations, repaired: repaired.violations },
        warnings: [...faulty.warnings, ...repaired.warnings],
      });
    } finally {
      workspace.close();
    }
  }
  const count = observations.length;
  const falsePositiveRate = observations.filter((o) => !o.cleanPassed).length / count;
  const firstPassYield = observations.filter((o) => o.firstPass).length / count;
  const catchRate = observations.filter((o) => o.caught).length / count;
  return {
    schemaVersion: 1,
    mode: repair ? 'live' : 'replay',
    scope: 'static content, architecture and duplicate calibration; runtime acceptance is not measured',
    ok: firstPassYield === 1 && falsePositiveRate === 0 && catchRate === 1,
    metrics: {
      firstPassYield,
      falsePositiveRate,
      catchRate,
      averageAttempts: observations.reduce((sum, o) => sum + o.attempts, 0) / count,
      estimatedCostUsd: observations.reduce((sum, o) => sum + o.estimatedCostUsd, 0),
    },
    warnings: falsePositiveRate > 0.05 ? ['False-positive rate exceeds 5%'] : [],
    observations,
  };
}
