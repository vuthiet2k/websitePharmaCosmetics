// risk-gate (docs/05 §2.4, P11): COMMITTABLE | AWAITING_HUMAN_APPROVAL. Tự nâng risk theo riskPatterns.
import { matchAny } from './util/glob.mjs';

function patternHits(text, patterns = []) {
  const hits = [];
  for (const p of patterns) {
    try {
      if (new RegExp(p, 'i').test(text)) hits.push(p);
    } catch {
      /* regex hỏng: auditor báo */
    }
  }
  return hits;
}

export function autoRaiseRisk(task, config) {
  const text = [task.title, task.spec, ...(task.files_allowed ?? [])].filter(Boolean).join('\n');
  const hits = patternHits(text, config.riskPatterns);
  const pathHits = (task.files_allowed ?? []).filter((f) => matchAny(f, config.riskPaths));
  if (task.risk === 'high') return { risk: 'high', raised: false, reasons: ['task.risk == high'] };
  if (hits.length || pathHits.length) {
    return {
      risk: 'high',
      raised: true,
      reasons: [...hits.map((h) => `riskPattern: ${h}`), ...pathHits.map((f) => `riskPath: ${f}`)],
    };
  }
  return { risk: task.risk ?? 'normal', raised: false, reasons: [] };
}

/**
 * @param {object} task
 * @param {string[]} changedFiles đường dẫn tương đối '/'
 * @param {object} config
 */
export function evaluateRisk(task, changedFiles, config) {
  const reasons = [];
  if (task.risk === 'high') reasons.push('task.risk == high');
  const text = [task.title, task.spec, ...changedFiles].filter(Boolean).join('\n');
  for (const p of patternHits(text, config.riskPatterns)) reasons.push(`riskPattern: ${p}`);
  for (const f of changedFiles) {
    if (matchAny(f, config.protectedPaths)) reasons.push(`protectedPath: ${f}`);
    if (matchAny(f, config.riskPaths)) reasons.push(`riskPath: ${f}`);
  }
  const status = reasons.length ? 'AWAITING_HUMAN_APPROVAL' : 'COMMITTABLE';
  return { status, reasons };
}
