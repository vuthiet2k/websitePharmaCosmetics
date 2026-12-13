// Operator/literal mutations are syntax-position based across languages; comments, strings and type syntax stay intact.
import { parsePolyglot, isPolyglotFile, walkSyntax, syntaxText } from './polyglot.mjs';

import { readJson } from '../util/fsx.mjs';
const vocabulary = readJson(new URL('./syntax-policy.json', import.meta.url));
const SWAP = vocabulary.operators;
const BINARY = new Set(vocabulary.binary);
const INTEGER = new Set(vocabulary.integers);

export async function syntaxMutants(code, file, env) {
  if (!isPolyglotFile(file)) return [];
  const parsed = await parsePolyglot(code, file, env);
  if (parsed.errors.length) throw new Error(parsed.errors.join('; '));
  const output = [];
  const add = (node, replacement) =>
    output.push({
      start: node.start,
      end: node.end,
      replacement,
      line: node.line,
      desc: `${syntaxText(node, code)}→${replacement}`,
    });
  for (const root of parsed.roots)
    walkSyntax(root, (node) => {
      const text = syntaxText(node, code);
      if (BINARY.has(node.type)) {
        const strings = node.children.some((child) => /string|template/.test(child.type));
        for (const child of node.children) {
          if (!child.named && SWAP[child.text] && !(strings && child.text === '+')) add(child, SWAP[child.text]);
        }
      }
      if (node.named && ['true', 'false', 'boolean_literal'].includes(node.type)) {
        const opposite = text.toLowerCase() === 'true' ? 'false' : 'true';
        add(node, root.language === 'python' ? opposite[0].toUpperCase() + opposite.slice(1) : opposite);
        return false;
      }
      if (node.named && INTEGER.has(node.type)) {
        const match = /^(\d[\d_]*)([ui](?:8|16|32|64|128|size))?$/.exec(text);
        if (match) add(node, `${BigInt(match[1].replaceAll('_', '')) + 1n}${match[2] ?? ''}`);
      }
      return true;
    });
  const unique = new Map(output.map((item) => [`${item.start}:${item.end}:${item.replacement}`, item]));
  return [...unique.values()].sort((a, b) => a.start - b.start);
}
