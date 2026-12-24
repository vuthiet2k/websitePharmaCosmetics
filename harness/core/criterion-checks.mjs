// Map evaluator findings to the criteria on the current task. Unreported criteria remain unchecked.
export function criterionChecks(task, findings) {
  const reported = new Map();
  const criteria = task.acceptance ?? [];
  for (const value of Array.isArray(findings) ? findings : []) {
    const index = value?.number - 1;
    if (!Number.isInteger(value?.number) || !criteria[index]) continue;
    const evidence = typeof value.evidence === 'string' ? value.evidence.trim().slice(0, 800) : '';
    const status = value.status === 'FAIL' || (value.status === 'PASS' && evidence) ? value.status : 'UNCHECKED';
    if (!reported.has(index) || status === 'FAIL') reported.set(index, { status, evidence });
  }
  return Object.fromEntries(
    criteria.flatMap((criterion, index) => {
      const prior = task.checks?.[`criterion:${criterion}`];
      const entry = reported.get(index);
      const keepFailure = prior === 'FAIL' && (!entry || entry.status === 'UNCHECKED');
      const status = keepFailure ? 'FAIL' : (entry?.status ?? 'UNCHECKED');
      const evidence = keepFailure ? (task.checks?.[`criterion-evidence:${criterion}`] ?? '') : (entry?.evidence ?? '');
      return [
        [`criterion:${criterion}`, status],
        [`criterion-evidence:${criterion}`, evidence],
      ];
    }),
  );
}

const CRITERION_PREFIXES = ['criterion:', 'criterion-evidence:'];
export const isCriterionCheck = (name) => CRITERION_PREFIXES.some((prefix) => String(name).startsWith(prefix));

/** Cổng kiểm tra thật trong task.checks: bỏ evaluator, risk và kết quả từng tiêu chí. */
export function gateChecks(checks) {
  return Object.entries(checks ?? {})
    .filter(([name]) => !['evaluator', 'risk'].includes(name) && !isCriterionCheck(name))
    .map(([name, status]) => ({ name, status }));
}

export function unmetCriteria(task) {
  return (task.acceptance ?? []).filter((criterion) => task.checks?.[`criterion:${criterion}`] === 'FAIL');
}

export function builderCriterionFailures(task, output) {
  if (typeof output !== 'string') return {};
  const findings = new Map();
  for (const line of output.split(/\r?\n/)) {
    const marker = /^\s*(?:[-*]\s*)?CHƯA ĐẠT\s*:?\s*(\d+)[-.)\s:–—]+(.*)$/iu.exec(line);
    if (!marker) continue;
    const item = task.acceptance?.[Number(marker[1]) - 1];
    if (!item || findings.has(item)) continue;
    findings.set(item, marker[2].trim().slice(0, 800));
  }
  return Object.fromEntries(
    [...findings].flatMap(([item, evidence]) => [
      [`criterion:${item}`, 'FAIL'],
      [`criterion-evidence:${item}`, evidence],
    ]),
  );
}
