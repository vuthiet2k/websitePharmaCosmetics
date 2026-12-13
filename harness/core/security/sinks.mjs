// AST checks handle aliases of child_process imports and distinguish literal shell programs from dynamic commands.
import { isAstFile, parseSource } from '../ast/parser.mjs';
import { walk } from '../ast/analyzers.mjs';

const literal = (node) =>
  node?.type === 'StringLiteral' || (node?.type === 'TemplateLiteral' && node.expressions.length === 0);
const nameOf = (node) => node?.name ?? node?.value;

export async function scanSinks(text, file, env) {
  if (!isAstFile(file))
    return text.split('\n').flatMap((line, index) => {
      const issues = [];
      if (/\beval\s*\(/.test(line)) issues.push({ rule: 'dynamic-eval', line: index + 1 });
      if (/\b(?:execute|query)\s*\([^\n]*(?:\+|\bf['"]|\.format\s*\()/.test(line))
        issues.push({ rule: 'sql-concatenation', line: index + 1 });
      if (/\b(?:os\.system|subprocess\.(?:run|Popen))\s*\([^\n]*shell\s*=\s*True/.test(line))
        issues.push({ rule: 'dynamic-process', line: index + 1 });
      return issues;
    });
  const parsed = await parseSource(text, file, env);
  const issues = parsed.errors.map(() => ({ rule: 'security-parse-error', line: 1 }));
  const processCalls = new Set();
  const namespaces = new Set();
  for (const program of parsed.programs)
    walk(program, (node) => {
      if (node.type === 'ImportDeclaration' && /^(node:)?child_process$/.test(node.source.value)) {
        for (const spec of node.specifiers) {
          if (spec.type === 'ImportSpecifier') processCalls.add(spec.local.name);
          else namespaces.add(spec.local.name);
        }
      }
      if (
        node.type === 'VariableDeclarator' &&
        node.init?.callee?.name === 'require' &&
        /^(node:)?child_process$/.test(node.init.arguments?.[0]?.value ?? '')
      ) {
        if (node.id.type === 'Identifier') namespaces.add(node.id.name);
        else for (const prop of node.id.properties ?? []) processCalls.add(prop.value.name);
      }
      return true;
    });
  for (const program of parsed.programs)
    walk(program, (node) => {
      const add = (rule) => issues.push({ rule, line: node.loc?.start.line ?? 1 });
      const call = node.type === 'CallExpression' || node.type === 'NewExpression';
      const callee = node.callee;
      if (call && ['eval', 'Function'].includes(callee?.name)) add('dynamic-eval');
      if (node.type === 'JSXAttribute' && node.name?.name === 'dangerouslySetInnerHTML') add('unsafe-html');
      if (call && callee?.type === 'MemberExpression' && /^(query|execute|raw)$/.test(nameOf(callee.property))) {
        const arg = node.arguments[0];
        if (arg?.type === 'BinaryExpression' || (arg?.type === 'TemplateLiteral' && arg.expressions.length))
          add('sql-concatenation');
      }
      if (call && (processCalls.has(callee?.name) || namespaces.has(callee?.object?.name))) {
        const arg = node.arguments[0];
        const args = node.arguments[1];
        const shell = node.arguments.some((item) =>
          item?.properties?.some(
            (p) => nameOf(p.key) === 'shell' && !(p.value?.type === 'BooleanLiteral' && p.value.value === false),
          ),
        );
        if (
          !literal(arg) ||
          (shell && args?.type === 'ArrayExpression' && args.elements.some((item) => !literal(item)))
        )
          add('dynamic-process');
      }
      return true;
    });
  return issues;
}
