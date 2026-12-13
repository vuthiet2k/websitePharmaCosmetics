// Aggregate repeated structural syntax across distinct failed tasks; matching stays in the shared AST layer.
import { structuralPatterns } from '../ast/patterns.mjs';
export { structuralPatterns, matchesAstRule } from '../ast/patterns.mjs';

export async function mineAstPatterns(patches, { minPatternTasks = 2, isSource = () => true, env } = {}) {
  const groups = new Map();
  for (const patch of patches) {
    for (const [file, code] of Object.entries(patch.sources ?? {})) {
      if (!isSource(file) || /(^|\/)(tests?|__tests__)\/|\.(test|spec)\./.test(file)) continue;
      for (const item of await structuralPatterns(code, file, env)) {
        const group = groups.get(item.fingerprint) ?? { ...item, tasks: new Set(), files: new Set(), occurrences: 0 };
        group.tasks.add(patch.taskId);
        group.files.add(file);
        group.occurrences += 1;
        groups.set(item.fingerprint, group);
      }
    }
  }
  return [...groups.values()]
    .filter((item) => item.tasks.size >= minPatternTasks)
    .sort((a, b) => b.tasks.size - a.tasks.size || a.fingerprint.localeCompare(b.fingerprint))
    .map((item, index) => ({
      id: `A${index + 1}`,
      type: 'astPattern',
      rule: {
        language: item.language,
        nodeType: item.nodeType,
        fingerprint: item.fingerprint,
        pattern: item.pattern,
        message: `Repeated structural failure in ${item.tasks.size} tasks`,
      },
      support: { tasks: [...item.tasks].sort(), files: [...item.files].sort(), occurrences: item.occurrences },
    }));
}
