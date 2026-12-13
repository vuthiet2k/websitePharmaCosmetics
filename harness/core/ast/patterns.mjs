// Structural candidates normalize identifiers/literals but retain known API sinks and syntax operators.
import crypto from 'node:crypto';
import { parsePolyglot, isPolyglotFile, walkSyntax, namedChildren } from './polyglot.mjs';

const ROOTS = new Set([
  'call_expression',
  'call',
  'return_statement',
  'binary_expression',
  'binary_operator',
  'if_statement',
  'if_expression',
  'conditional_expression',
  'ternary_expression',
  'assignment',
]);
const SINKS = new Set(['eval', 'exec', 'Function', 'panic', 'unwrap', 'query', 'execute']);
const LITERAL = /^(number|integer|float|true|false|string|.*_literal)$/;

function normalized(node) {
  if (/identifier$/.test(node.type)) return SINKS.has(node.text) ? `identifier:${node.text}` : '$identifier';
  if (LITERAL.test(node.type)) return '$literal';
  return `${node.type}(${node.children.map(normalized).join(',')})`;
}

export async function structuralPatterns(code, file, env) {
  if (!isPolyglotFile(file)) return [];
  const parsed = await parsePolyglot(code, file, env);
  if (parsed.errors.length) return [];
  const output = [];
  for (const root of parsed.roots)
    walkSyntax(root, (node) => {
      if (!ROOTS.has(node.type) || namedChildren(node).length === 0) return true;
      const pattern = normalized(node);
      if (pattern.length > 16000) return true;
      const fingerprint = crypto.createHash('sha256').update(`${root.language}:${pattern}`).digest('hex');
      output.push({ language: root.language, nodeType: node.type, pattern, fingerprint, line: node.line });
      return true;
    });
  return output;
}

export async function matchesAstRule(rule, code, file, env) {
  return (await structuralPatterns(code, file, env)).some((item) => item.fingerprint === rule.fingerprint);
}
