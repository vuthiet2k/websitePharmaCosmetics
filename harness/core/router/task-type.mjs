// Loại task cho Router/telemetry: `task.type` nếu Planner ghi, ngược lại suy từ files_allowed (tất định).
import { matchAny } from '../util/glob.mjs';

export const TASK_TYPES = ['ui', 'api', 'data', 'test', 'config', 'docs', 'logic'];

const RULES = [
  ['test', (f) => f.every((x) => /(^|\/)(tests?|__tests__)\/|\.(test|spec)\./.test(x))],
  ['docs', (f) => f.every((x) => /\.(md|mdx|txt|rst)$/.test(x))],
  ['config', (f) => f.every((x) => /\.(json|ya?ml|toml|ini)$|(^|\/)\.[\w-]+rc/.test(x))],
  ['ui', (f) => f.some((x) => /\.(vue|tsx|jsx|svelte|css|scss)$|(^|\/)(components|views|pages|ui)\//.test(x))],
  ['data', (f) => f.some((x) => /(^|\/)(migrations?|db|database|sql|schema)\/|\.sql$/.test(x))],
  ['api', (f) => f.some((x) => /(^|\/)(routes?|controllers?|api|handlers?|endpoints?)\//.test(x))],
];

export function inferTaskType(task, config = {}) {
  if (task.type && TASK_TYPES.includes(task.type)) return task.type;
  const custom = (config.router?.taskTypes ?? []).find((t) =>
    (task.files_allowed ?? []).some((f) => matchAny(f, t.include)),
  );
  if (custom) return custom.name;
  const files = task.files_allowed ?? [];
  if (!files.length) return 'logic';
  return RULES.find(([, test]) => test(files))?.[0] ?? 'logic';
}
