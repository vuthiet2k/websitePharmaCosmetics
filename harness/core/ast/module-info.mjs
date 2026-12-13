// Common symbols/imports from real WASM syntax, including private functions useful to incident stack resolution.
import { LANGUAGES, walkSyntax, fieldOf, namedChildren, syntaxText } from './polyglot.mjs';

function unquote(node, source) {
  const value = syntaxText(node, source);
  if (!value) return '';
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  return value.replace(/^['`]|['`]$/g, '');
}

function publicSymbol(node, parent, language, name, source) {
  if (language === 'python') return !name.startsWith('_');
  if (language === 'go') return /^[A-Z]/.test(name);
  if (language === 'rust') return namedChildren(node).some((n) => n.type === 'visibility_modifier');
  return parent?.type === 'export_statement' || /^export\b/.test(syntaxText(node, source));
}

function importsAt(node, language, source) {
  const line = node.line;
  if (node.type === 'import_statement' || node.type === 'export_statement') {
    const from = fieldOf(node, 'source');
    if (from)
      return [
        { source: unquote(from, source), line, typeOnly: /^(import|export)\s+type\b/.test(syntaxText(node, source)) },
      ];
  }
  if (language === 'python') {
    if (node.type === 'import_from_statement')
      return [{ source: syntaxText(fieldOf(node, 'module_name'), source), line }];
    if (node.type === 'import_statement')
      return namedChildren(node).map((n) => ({
        source: syntaxText(fieldOf(n, 'name') ?? n, source),
        line,
      }));
  }
  if (language === 'go' && node.type === 'import_spec')
    return [{ source: unquote(fieldOf(node, 'path'), source), line }];
  if (language === 'rust') {
    if (node.type === 'use_declaration') {
      const argument = fieldOf(node, 'argument');
      const text = syntaxText(argument, source).replace(/\s+as\s+\w+$/, '');
      return [{ source: text.replace(/::\{[\s\S]*$/, ''), line }];
    }
    if (node.type === 'mod_item' && !fieldOf(node, 'body'))
      return [{ source: `self::${syntaxText(fieldOf(node, 'name'), source)}`, line }];
  }
  if (node.type === 'call_expression') {
    const callee = syntaxText(fieldOf(node, 'function'), source);
    if (callee !== 'require' && callee !== 'import') return [];
    const argument = namedChildren(fieldOf(node, 'arguments'))[0];
    if (argument?.type === 'string') return [{ source: unquote(argument, source), line, dynamic: true }];
  }
  return [];
}

export function moduleInfo(parsed) {
  const symbols = [];
  const imports = [];
  const calls = [];
  for (const root of parsed.roots) {
    const policy = LANGUAGES[root.language];
    walkSyntax(root, (node, parent) => {
      imports.push(...importsAt(node, root.language, parsed.source));
      const nameNode = fieldOf(node, 'name');
      const name = syntaxText(nameNode, parsed.source);
      const isFunction = policy.functions.includes(node.type);
      const isStructure = policy.structures.includes(node.type);
      const variable = node.type === 'variable_declarator';
      const value = fieldOf(node, 'value');
      const functionValue = variable && /^(arrow_function|function_expression|generator_function)$/.test(value?.type);
      const exportedVariable = variable && parent?.type === 'lexical_declaration';
      if (name && (isFunction || isStructure || functionValue || exportedVariable)) {
        const isPublic =
          publicSymbol(node, parent, root.language, name, parsed.source) ||
          (exportedVariable && /^export\b/.test(parsed.source.slice(Math.max(0, parent.start - 7), parent.start)));
        if (isFunction || isStructure || functionValue || isPublic)
          symbols.push({
            name,
            kind: node.type,
            line: node.line,
            endLine: node.endLine,
            public: isPublic,
          });
      }
      if (node.type === 'call_expression' || node.type === 'call') {
        calls.push({ name: syntaxText(fieldOf(node, 'function'), parsed.source), line: node.line });
      }
      return true;
    });
  }
  return { symbols, imports: imports.filter((i) => i.source), calls };
}
