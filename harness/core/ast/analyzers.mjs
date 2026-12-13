// Phân tích AST tất định: ternary lồng (G06), literal dữ liệu (G11), import/export (graph, fitness).
const FUNCTION_TYPES = new Set([
  'FunctionExpression',
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'ObjectMethod',
  'ClassMethod',
  'ClassPrivateMethod',
]);
const SKIP_KEYS = new Set([
  'loc',
  'start',
  'end',
  'extra',
  'leadingComments',
  'trailingComments',
  'innerComments',
  'range',
  'typeAnnotation',
  'returnType',
  'typeParameters',
]);

export function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  if (visit(node, parent) === false) return;
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key)) continue;
    if (Array.isArray(value)) for (const child of value) walk(child, visit, node);
    else if (value && typeof value.type === 'string') walk(value, visit, node);
  }
}

function containsTernary(node) {
  let found = null;
  walk(node, (n) => {
    if (found) return false;
    if (FUNCTION_TYPES.has(n.type)) return false;
    if (n.type === 'ConditionalExpression') {
      found = n;
      return false;
    }
    return true;
  });
  return found;
}

// TSConditionalType (A extends B ? C : D) là node khác loại → không bao giờ bị tính.
export function findNestedTernaries(program) {
  const hits = [];
  walk(program, (n) => {
    if (n.type !== 'ConditionalExpression') return true;
    for (const branch of [n.test, n.consequent, n.alternate]) {
      const inner = containsTernary(branch);
      if (inner) {
        hits.push({ line: inner.loc?.start.line ?? n.loc?.start.line });
        return false;
      }
    }
    return true;
  });
  return hits;
}

const PRIMITIVE = new Set(['StringLiteral', 'NumericLiteral', 'BooleanLiteral', 'NullLiteral', 'BigIntLiteral']);

function isPrimitive(node) {
  if (!node) return false;
  if (PRIMITIVE.has(node.type)) return true;
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0;
  if (node.type === 'UnaryExpression' && node.operator === '-') return node.argument.type === 'NumericLiteral';
  return false;
}

function isDataObject(node) {
  if (node?.type !== 'ObjectExpression' || node.properties.length < 2) return false;
  return node.properties.every(
    (p) =>
      p.type === 'ObjectProperty' &&
      !p.computed &&
      (isPrimitive(p.value) || isDataObject(p.value) || isPrimitiveArray(p.value)),
  );
}

function isPrimitiveArray(node) {
  return node?.type === 'ArrayExpression' && node.elements.length >= 3 && node.elements.every(isPrimitive);
}

const MOCK_NAME = /^(mock|fake|dummy|sample|stub)(Data|Users?|Items?|List|Rows?|Records?|[A-Z_])/;

/**
 * Đếm literal dữ liệu: object chỉ chứa giá trị nguyên thuỷ (≥ 2 thuộc tính) và mảng nguyên thuỷ (≥ 3 phần tử).
 * Object dữ liệu lồng trong object dữ liệu chỉ tính 1 lần (tính ở cấp ngoài cùng).
 */
export function countDataLiterals(program) {
  let count = 0;
  const lines = [];
  const mockVars = [];
  walk(program, (n) => {
    if (
      n.type === 'VariableDeclarator' &&
      n.id?.type === 'Identifier' &&
      MOCK_NAME.test(n.id.name) &&
      ['ArrayExpression', 'ObjectExpression'].includes(n.init?.type)
    ) {
      mockVars.push({ name: n.id.name, line: n.loc?.start.line });
    }
    if (isDataObject(n) || isPrimitiveArray(n)) {
      count += 1;
      lines.push(n.loc?.start.line);
      return false;
    }
    return true;
  });
  return { count, lines, mockVars };
}

function literalArg(node) {
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0].value.cooked;
  return null;
}

export function collectModuleInfo(program) {
  const imports = [];
  const exports = [];
  walk(program, (n) => {
    if (n.type === 'ImportDeclaration')
      imports.push({ source: n.source.value, line: n.loc?.start.line, typeOnly: n.importKind === 'type' });
    else if ((n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') && n.source) {
      imports.push({ source: n.source.value, line: n.loc?.start.line, reexport: true });
    }
    if (n.type === 'CallExpression') {
      const isRequire = n.callee.type === 'Identifier' && n.callee.name === 'require';
      const isDynamic = n.callee.type === 'Import';
      const src = literalArg(n.arguments?.[0]);
      if ((isRequire || isDynamic) && src) imports.push({ source: src, line: n.loc?.start.line, dynamic: isDynamic });
    }
    if (n.type === 'ImportExpression') {
      const src = literalArg(n.source);
      if (src) imports.push({ source: src, line: n.loc?.start.line, dynamic: true });
    }
    const line = n.loc?.start.line;
    if (n.type === 'ExportDefaultDeclaration') exports.push({ name: 'default', kind: n.declaration?.type, line });
    if (n.type === 'ExportNamedDeclaration') exports.push(...namedExports(n).map((e) => ({ ...e, line })));
    return true;
  });
  return { imports, exports };
}

function namedExports(n) {
  const out = [];
  const d = n.declaration;
  if (d?.declarations) for (const v of d.declarations) if (v.id?.name) out.push({ name: v.id.name, kind: 'variable' });
  if (d?.id?.name) out.push({ name: d.id.name, kind: d.type });
  for (const s of n.specifiers ?? []) out.push({ name: s.exported?.name ?? s.exported?.value, kind: 'specifier' });
  return out;
}
