// Structured PRDs/issue bodies are parsed deterministically; missing task fields become questions, never guesses.
const LISTS = { uses: 'uses', files: 'files', depends: 'depends_on', 'depends on': 'depends_on' };

export function parseSpec(input) {
  const text = typeof input === 'string' ? input : input?.body;
  if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024)
    throw new Error('Spec must be bounded Markdown');
  const tasks = [];
  const questions = [];
  let current = null;
  let acceptance = false;
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    const heading = /^#{2,3}\s+(?:Task\s+)?([A-Za-z][\w.-]*)\s*:\s*(.+)$/i.exec(line);
    if (heading) {
      current = {
        id: heading[1],
        title: heading[2],
        uses: [],
        files: [],
        depends_on: [],
        acceptance: [],
        line: index + 1,
      };
      tasks.push(current);
      acceptance = false;
      continue;
    }
    if (!current) continue;
    const field = /^(uses|files|depends(?: on)?|risk)\s*:\s*(.*)$/i.exec(line);
    if (field) {
      acceptance = false;
      const key = field[1].toLowerCase();
      if (key === 'risk') {
        if (current.risk && current.risk !== field[2]) questions.push(`${current.id}: conflicting risk declarations`);
        current.risk = field[2];
      } else
        current[LISTS[key]].push(
          ...field[2]
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
        );
      continue;
    }
    if (/^(?:#{1,6}\s*)?Acceptance(?: criteria)?\s*:?$/i.test(line)) {
      acceptance = true;
      continue;
    }
    if (line.startsWith('#')) {
      acceptance = false;
      continue;
    }
    if (acceptance && /^[-*]\s+/.test(line)) current.acceptance.push(line.replace(/^[-*]\s+/, ''));
  }
  if (!tasks.length) questions.push('Define tasks using "## Task ID: title", Uses, Files and Acceptance criteria.');
  if (tasks.length > 100) throw new Error('Spec task budget exceeded');
  return { tasks, questions };
}

export function requirementQuestions(task) {
  const questions = [];
  if (!task.acceptance.length) questions.push(`${task.id}: provide observable acceptance criteria.`);
  if (
    /\b(TBD|maybe|somehow|quickly|as appropriate|and\/or)\b|\betc\./i.test([task.title, ...task.acceptance].join(' '))
  )
    questions.push(`${task.id}: replace ambiguous wording with a specific observable requirement.`);
  const positive = new Set();
  const negative = new Set();
  for (const requirement of task.acceptance) {
    const value = requirement
      .toLowerCase()
      .replace(/[.!]+$/, '')
      .trim();
    const negated = /^(?:must not|shall not|must never|do not)\s+/.test(value);
    const key = value.replace(/^(?:must not|shall not|must never|do not|must|shall)\s+/, '');
    (negated ? negative : positive).add(key);
  }
  for (const key of positive) if (negative.has(key)) questions.push(`${task.id}: contradictory requirement "${key}".`);
  return questions;
}
