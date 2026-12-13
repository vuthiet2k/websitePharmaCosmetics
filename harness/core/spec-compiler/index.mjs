// Resolve declared symbols against the real graph, prove scope/dependencies and return a ready-to-load feature DAG.
import path from 'node:path';
import { loadGraph } from '../graph/query.mjs';
import { validateDag } from '../orchestrator/dag.mjs';
import { autoRaiseRisk } from '../risk-gate.mjs';
import { matchAny } from '../util/glob.mjs';
import { loadFeatureList } from '../state.mjs';
import { parseSpec, requirementQuestions } from './parse.mjs';

function safePath(file) {
  return (
    typeof file === 'string' &&
    file.length > 0 &&
    !path.isAbsolute(file) &&
    !/^[A-Za-z]:/.test(file) &&
    !file.includes('\\') &&
    !file.split('/').includes('..')
  );
}

function definitions(graph, query) {
  const [qualified, name] = query.includes('#') ? query.split('#') : [null, query];
  const out = [];
  for (const [file, entry] of Object.entries(graph.files)) {
    if (qualified && file !== qualified) continue;
    for (const symbol of entry.symbols) if (symbol.name === name) out.push({ file, name, line: symbol.line });
  }
  return out;
}

export async function compileSpec(root, input, config, { env = process.env, graph, existing } = {}) {
  const parsed = parseSpec(input);
  const knowledge = graph ?? (await loadGraph(root, config, { rebuild: true, env }));
  const questions = [...parsed.questions];
  const known = existing ?? loadFeatureList(root).tasks;
  const tasks = [];
  for (const source of parsed.tasks) {
    questions.push(...requirementQuestions(source));
    if (known.some((task) => task.id === source.id)) questions.push(`${source.id}: this task ID already exists.`);
    const resolved = [];
    for (const query of source.uses) {
      const matches = definitions(knowledge, query);
      if (matches.length !== 1)
        questions.push(`${source.id}: symbol "${query}" has ${matches.length} definitions; qualify file#symbol.`);
      else resolved.push(matches[0]);
    }
    if (!source.uses.length) questions.push(`${source.id}: name the existing symbols this task uses.`);
    const files = [...new Set(source.files.length ? source.files : resolved.map((symbol) => symbol.file))];
    if (!files.length) questions.push(`${source.id}: define a file scope or resolvable existing symbols.`);
    for (const file of files)
      if (!safePath(file)) questions.push(`${source.id}: file scope must use relative project paths.`);
    for (const symbol of resolved)
      if (!matchAny(symbol.file, files))
        questions.push(`${source.id}: ${symbol.file} is used but excluded from the declared file scope.`);
    if (source.risk && !['normal', 'high'].includes(source.risk))
      questions.push(`${source.id}: risk must be normal or high.`);
    const task = {
      id: source.id,
      title: source.title,
      status: 'NEW',
      acceptance: source.acceptance,
      uses: [...new Set(resolved.map((symbol) => symbol.file))],
      uses_symbols: resolved,
      files_allowed: files,
      depends_on: [...new Set(source.depends_on)],
      risk: source.risk ?? 'normal',
    };
    const risk = autoRaiseRisk(task, config).risk;
    if (source.risk === 'normal' && risk === 'high')
      questions.push(`${source.id}: declared normal risk conflicts with sensitive scope.`);
    task.risk = risk;
    tasks.push(task);
  }
  const dag = validateDag([...known, ...tasks]);
  questions.push(...dag.errors);
  return {
    ok: questions.length === 0,
    questions: [...new Set(questions)],
    plan: questions.length ? null : { schemaVersion: 1, tasks },
    resolvedSymbols: tasks.flatMap((task) => task.uses_symbols),
  };
}
