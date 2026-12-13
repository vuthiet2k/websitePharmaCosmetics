// Human-reviewed AST proposals use the same fingerprint matcher as counterfactual replay and cannot execute code.
import { isPolyglotFile } from '../ast/polyglot.mjs';
import { structuralPatterns } from '../ast/patterns.mjs';
import { matchAny } from '../util/glob.mjs';

export async function checkLearnedPatterns(file, before, after, config, env) {
  const rules = config.rules?.astPatterns ?? [];
  if (!rules.length || !isPolyglotFile(file)) return [];
  const selected = rules.filter((rule) => !rule.appliesTo?.length || matchAny(file, rule.appliesTo));
  if (!selected.length) return [];
  const previous = before ? await structuralPatterns(before, file, env) : [];
  const current = await structuralPatterns(after, file, env);
  const violations = [];
  for (const rule of selected) {
    if (!/^[a-f0-9]{64}$/.test(rule.fingerprint ?? '')) throw new Error('Invalid learned AST fingerprint');
    const old = previous.filter((item) => item.fingerprint === rule.fingerprint).length;
    const hits = current.filter((item) => item.fingerprint === rule.fingerprint);
    if (hits.length > old)
      violations.push({
        code: 'G10',
        line: hits.at(-1).line,
        message: rule.message ?? `Historical AST anti-pattern ${rule.fingerprint.slice(0, 12)}`,
      });
  }
  return violations;
}
