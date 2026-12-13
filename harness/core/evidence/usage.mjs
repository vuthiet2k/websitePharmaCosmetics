// Cost estimates are derived from controller-recorded provider events, never a constant displayed as measured usage.
import fs from 'node:fs';
import path from 'node:path';
import { readText } from '../util/fsx.mjs';
import { parseJsonl } from '../memory/telemetry.mjs';
import { eventCost } from '../orchestrator/telemetry.mjs';

export function evidenceUsage(root, taskId, config) {
  const file = path.join(root, '.agent/state/run-log.jsonl');
  if (!fs.existsSync(file)) return null;
  if (fs.statSync(file).size > 16 * 1024 * 1024) throw new Error('Archive controller events before collecting usage');
  const events = parseJsonl(readText(file)).filter(
    (event) => event.taskId === taskId && (event.type === 'provider' || event.type === 'arena'),
  );
  if (!events.length) return null;
  const total = events.reduce((sum, event) => sum + eventCost(event, config), 0);
  if (!Number.isFinite(total) || total < 0) throw new Error('Invalid controller usage estimate');
  return Number(total.toFixed(6));
}
