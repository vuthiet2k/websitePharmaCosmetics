// Portable WASM parsing with a bounded, disposable native tree and a shared language-neutral syntax representation.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readJson } from '../util/fsx.mjs';
import { resolveBrain } from '../paths.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { extractVueScripts } from './parser.mjs';

export const LANGUAGES = readJson(new URL('./languages.json', import.meta.url));
const localRequire = createRequire(import.meta.url);
const languages = new Map();
let runtime = null;

export function languageOf(file) {
  const extension = path.extname(file).toLowerCase();
  if (extension === '.vue') return 'vue';
  return Object.keys(LANGUAGES).find((key) => LANGUAGES[key].extensions.includes(extension)) ?? null;
}

export function isPolyglotFile(file) {
  return Boolean(languageOf(file));
}

function dependency(name, env) {
  try {
    return localRequire.resolve(name);
  } catch {
    const brain = resolveBrain({ env });
    if (brain) return createRequire(path.join(brain, 'package.json')).resolve(name);
    throw new HarnessError('PARSER_UNAVAILABLE', `Install the WASM parser dependency ${name}`, { exit: EXIT.ENV });
  }
}

async function grammar(language, env) {
  try {
    runtime ??= (async () => {
      const module = await import(/* @vite-ignore */ pathToFileURL(dependency('web-tree-sitter', env)).href);
      await module.Parser.init();
      return module;
    })();
    const module = await runtime;
    if (!languages.has(language)) {
      const name = LANGUAGES[language]?.grammar;
      if (!name) throw new Error(`Unknown language ${language}`);
      const location = dependency(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${name}.wasm`, env);
      languages.set(language, module.Language.load(location));
    }
    return { Parser: module.Parser, language: await languages.get(language) };
  } catch (error) {
    throw new HarnessError('PARSER_UNAVAILABLE', `WASM parser unavailable: ${error.message}`, { exit: EXIT.ENV });
  }
}

function serialize(node, unit, budget, depth = 0) {
  budget.count += 1;
  if (budget.count > 100000 || depth > 256) throw new Error('Syntax tree budget exceeded');
  const children = [];
  for (let index = 0; index < node.childCount; index += 1) {
    const child = serialize(node.child(index), unit, budget, depth + 1);
    child.field = node.fieldNameForChild(index) ?? null;
    children.push(child);
  }
  return {
    type: node.type,
    named: node.isNamed,
    start: unit.offset + node.startIndex,
    end: unit.offset + node.endIndex,
    line: unit.line + node.startPosition.row,
    endLine: unit.line + node.endPosition.row,
    text: children.length ? null : node.text,
    children,
  };
}

function unitsOf(code, file) {
  const language = languageOf(file);
  if (language !== 'vue') return [{ code, language, offset: 0, line: 1 }];
  let offset = 0;
  return extractVueScripts(code).map((block) => {
    const start = code.indexOf(block.code, offset);
    offset = start + block.code.length;
    const lang = { ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'javascript' }[block.lang];
    return { code: block.code, language: lang, offset: start, line: block.startLine };
  });
}

export async function parsePolyglot(code, file, env = process.env) {
  if (!isPolyglotFile(file)) throw new Error(`No WASM grammar registered for ${file}`);
  if (Buffer.byteLength(code) > 2 * 1024 * 1024) throw new Error('Source exceeds WASM parse budget');
  const roots = [];
  const errors = [];
  for (const unit of unitsOf(code, file)) {
    const { Parser, language } = await grammar(unit.language, env);
    const parser = new Parser();
    let tree;
    try {
      parser.setLanguage(language);
      tree = parser.parse(unit.code);
      if (!tree) throw new Error('WASM parser returned no tree');
      const root = serialize(tree.rootNode, unit, { count: 0 });
      root.language = unit.language;
      roots.push(root);
      if (tree.rootNode.hasError) errors.push(`Invalid ${unit.language} syntax in ${file}`);
    } finally {
      tree?.delete();
      parser.delete();
    }
  }
  return { language: languageOf(file), source: code, roots, errors, engine: 'web-tree-sitter' };
}

export function walkSyntax(root, visit, parent = null) {
  if (!root || visit(root, parent) === false) return;
  for (const child of root.children) walkSyntax(child, visit, root);
}

export const fieldOf = (node, name) => node?.children?.find((child) => child.field === name) ?? null;
export const namedChildren = (node) => node?.children?.filter((child) => child.named) ?? [];
export const syntaxText = (node, source) => (node ? source.slice(node.start, node.end) : '');
