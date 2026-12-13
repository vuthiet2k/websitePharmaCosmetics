// G06/G11 operate on parsed syntax for every registered language, with the same literal/context policy.
import { LANGUAGES, walkSyntax, fieldOf, namedChildren, syntaxText } from './polyglot.mjs';

import { readJson } from '../util/fsx.mjs';
const vocabulary = readJson(new URL('./syntax-policy.json', import.meta.url));
const PRIMITIVES = new Set(vocabulary.primitives);
const STRINGS = new Set(vocabulary.strings);
const ARRAYS = new Set(vocabulary.arrays);
const OBJECTS = new Set(vocabulary.objects);
const SCOPES = new Set(vocabulary.scopes);
const MOCK = /^(mock|fake|dummy|sample|stub)(Data|Users?|Items?|List|Rows?|Records?|[A-Z_])/;

function unwrap(node) {
  if (['literal_element', 'expression_list', 'parenthesized_expression'].includes(node?.type)) {
    const children = namedChildren(node);
    if (children.length === 1) return unwrap(children[0]);
  }
  return node;
}

function primitive(node) {
  const value = unwrap(node);
  if (!value) return false;
  if (PRIMITIVES.has(value.type)) return true;
  if (STRINGS.has(value.type)) {
    let dynamic = false;
    walkSyntax(value, (n) => {
      if (/interpolation|substitution/.test(n.type)) dynamic = true;
    });
    return !dynamic;
  }
  if (['unary_expression', 'unary_operator'].includes(value.type)) {
    return value.children[0]?.text === '-' && primitive(namedChildren(value).at(-1));
  }
  return false;
}

function dataObject(node) {
  let entries = namedChildren(node);
  if (OBJECTS.has(node.type) && ['composite_literal', 'struct_expression'].includes(node.type)) {
    entries = namedChildren(fieldOf(node, 'body'));
  }
  if (entries.length < 2) return false;
  return entries.every((entry) => {
    if (!['pair', 'field_initializer', 'keyed_element'].includes(entry.type)) return false;
    if (fieldOf(entry, 'key')?.type === 'computed_property_name') return false;
    const value = fieldOf(entry, 'value');
    return primitive(value) || dataLiteral(unwrap(value));
  });
}

function dataLiteral(node) {
  if (!node) return false;
  if (ARRAYS.has(node.type)) {
    const children = namedChildren(node);
    return children.length >= 3 && children.every(primitive);
  }
  if (node.type === 'composite_literal') {
    const elements = namedChildren(fieldOf(node, 'body'));
    if (elements.length >= 3 && elements.every(primitive)) return true;
  }
  return OBJECTS.has(node.type) && dataObject(node);
}

function nestedIn(branch, kinds) {
  let nested = null;
  walkSyntax(branch, (node) => {
    if (nested || SCOPES.has(node.type)) return false;
    if (kinds.includes(node.type)) {
      nested = node;
      return false;
    }
    return true;
  });
  return nested;
}

export function analyzeSyntax(parsed) {
  const nested = [];
  const literals = { count: 0, lines: [], mockVars: [] };
  for (const root of parsed.roots) {
    const kinds = LANGUAGES[root.language].conditionals;
    walkSyntax(root, (node) => {
      if (!kinds.includes(node.type)) return true;
      for (const branch of namedChildren(node)) {
        const found = nestedIn(branch, kinds);
        if (found) nested.push({ line: found.line });
      }
      return true;
    });
    walkSyntax(root, (node) => {
      const name = fieldOf(node, 'name') ?? fieldOf(node, 'left') ?? fieldOf(node, 'pattern');
      const value = unwrap(fieldOf(node, 'value') ?? fieldOf(node, 'right'));
      if (
        name?.type === 'identifier' &&
        MOCK.test(syntaxText(name, parsed.source)) &&
        (ARRAYS.has(value?.type) || OBJECTS.has(value?.type))
      ) {
        literals.mockVars.push({ name: syntaxText(name, parsed.source), line: node.line });
      }
      if (dataLiteral(node)) {
        literals.count += 1;
        literals.lines.push(node.line);
        return false;
      }
      return true;
    });
  }
  return { nested, literals, errors: parsed.errors };
}
