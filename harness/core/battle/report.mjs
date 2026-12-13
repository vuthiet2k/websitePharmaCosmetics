// Preserve measured calibration results in hot state and the existing vault/spool archive.
import path from 'node:path';
import { writeJson, writeText } from '../util/fsx.mjs';
import { archiveContext, writeArtifact } from '../archiver.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { loadProtocol, protocolRoot, validateDoc } from '../schema/index.mjs';

export function battleMarkdown(report) {
  const m = report.metrics;
  const lines = [
    '# Battle calibration',
    '',
    `Mode: ${report.mode}`,
    `Scope: ${report.scope}`,
    '',
    '| First-pass yield | False-positive rate | Catch rate | Average attempts | Estimated USD |',
    '| --- | --- | --- | --- | --- |',
    `| ${m.firstPassYield * 100}% | ${m.falsePositiveRate * 100}% | ${m.catchRate * 100}% | ` +
      `${m.averageAttempts} | ${m.estimatedCostUsd} |`,
    '',
    '| Scenario | Gate | Fault / repair status | First pass | Fault / repair ms |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const o of report.observations) {
    for (const [gate, t] of Object.entries(o.gates)) {
      lines.push(
        `| ${o.id} | ${gate} | ${t.faultStatus ?? 'unrecorded'} / ${t.repairStatus ?? 'unrecorded'} | ` +
          `${o.firstPass ?? o.repairedPassed} | ` +
          `${t.faultMs.toFixed(3)} / ${t.repairMs.toFixed(3)} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

export function saveBattleReport(root, report, { env = process.env, config } = {}) {
  const errors = validateDoc(loadProtocol(protocolRoot(root)), 'battle-report.schema.json', report);
  if (errors.length) throw new Error(`Invalid battle report: ${errors.join('; ')}`);
  const relative = '.agent/state/battle/latest';
  const markdown = battleMarkdown(report);
  writeJson(path.join(root, `${relative}.json`), report);
  writeText(path.join(root, `${relative}.md`), markdown);
  const context = archiveContext(root, { vaultDir: locateVaultDir(root, env), config });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const prefix = `battle/${stamp}`;
  writeArtifact({ ...context, append: false }, `${prefix}.json`, JSON.stringify(report, null, 2));
  writeArtifact({ ...context, append: false }, `${prefix}.md`, markdown);
  return { json: `${relative}.json`, markdown: `${relative}.md`, archive: prefix };
}
