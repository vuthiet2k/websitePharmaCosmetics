// Human-reviewed AST proposals and zero-FP promoted regex rules share G10 enforcement without executing code.
import path from 'node:path';
import { isPolyglotFile } from '../ast/polyglot.mjs';
import { structuralPatterns } from '../ast/patterns.mjs';
import { readJson } from '../util/fsx.mjs';
import { matchAny } from '../util/glob.mjs';
import { addedLines } from './content-rules.mjs';

function resolveRoot(config, env, root) {
  if (typeof root === 'string' && root.trim()) return root;
  if (typeof config?.root === 'string' && config.root.trim()) return config.root;
  if (typeof env?.root === 'string' && env.root.trim()) return env.root;
  if (typeof env?.HANESS_ROOT === 'string' && env.HANESS_ROOT.trim()) return env.HANESS_ROOT;
  return null;
}

function loadPromotedRules(root) {
  if (!root) return [];
  const rulesPath = path.join(root, '.agent', 'state', 'promoted-rules.json');
  try {
    const raw = readJson(rulesPath, []);
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.rules)) return raw.rules;
    return [];
  } catch {
    return [];
  }
}

function compilePattern(pattern) {
  if (typeof pattern !== 'string' || pattern.length === 0) return null;
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

function checkPromotedRules(file, before, after, root) {
  const rules = loadPromotedRules(root);
  if (!rules.length) return [];
  const added = addedLines(before, after);
  if (!added.length) return [];
  const violations = [];
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue;
    if (rule.appliesTo?.length && !matchAny(file, rule.appliesTo)) continue;
    const regex = compilePattern(rule.pattern);
    if (!regex) continue;
    const hit = added.find((line) => regex.test(line.text));
    if (!hit) continue;
    const fallback = `Promoted rule ${rule.id ?? 'unknown'}`;
    const message = typeof rule.message === 'string' && rule.message.trim() ? rule.message : fallback;
    violations.push({ code: 'G10', line: hit.line, message });
  }
  return violations;
}

async function checkAstPatterns(file, before, after, config, env) {
  const rules = config?.rules?.astPatterns ?? [];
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
    if (hits.length > old) {
      violations.push({
        code: 'G10',
        line: hits.at(-1).line,
        message: rule.message ?? `Historical AST anti-pattern ${rule.fingerprint.slice(0, 12)}`,
      });
    }
  }
  return violations;
}

export async function checkLearnedPatterns(file, before, after, config = {}, env, root) {
  const projectRoot = resolveRoot(config, env, root);
  const astViolations = await checkAstPatterns(file, before, after, config, env);
  const promotedViolations = checkPromotedRules(file, before, after, projectRoot);
  return [...astViolations, ...promotedViolations];
}
