// Parser JS/TS/JSX/Vue thật (@babel/parser). Định vị parser: node_modules gần nhất → node_modules của brain.
// Không có parser → PARSER_UNAVAILABLE (ENVIRONMENT, P10): không rơi về regex.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { resolveBrain } from '../paths.mjs';

let parserModule = null;

export async function loadParser(env = process.env) {
  if (parserModule) return parserModule;
  try {
    parserModule = await import('@babel/parser');
  } catch {
    const brain = resolveBrain({ env });
    if (brain) {
      try {
        const req = createRequire(path.join(brain, 'package.json'));
        parserModule = await import(pathToFileURL(req.resolve('@babel/parser')).href);
      } catch {
        parserModule = null;
      }
    }
  }
  if (!parserModule) {
    throw new HarnessError(
      'PARSER_UNAVAILABLE',
      'PARSER_UNAVAILABLE: không tìm thấy @babel/parser (cài trong dự án hoặc đặt HANESS_HOME)',
      { exit: EXIT.ENV },
    );
  }
  parserModule = parserModule.default?.parse ? parserModule.default : parserModule;
  return parserModule;
}

const AST_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx', '.vue']);

export function isAstFile(file) {
  return AST_EXT.has(path.extname(file).toLowerCase());
}

function pluginsFor(ext, lang) {
  if (lang === 'ts' || ['.ts', '.mts', '.cts'].includes(ext)) return ['typescript'];
  if (lang === 'tsx' || ext === '.tsx') return ['typescript', 'jsx'];
  return ['jsx'];
}

// Tách khối <script> của Vue SFC, giữ số dòng gốc để báo lỗi đúng dòng.
export function extractVueScripts(code) {
  const blocks = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(code))) {
    const attrs = m[1];
    const lang = /lang=["']?(tsx?|jsx?)["']?/.exec(attrs)?.[1] ?? 'js';
    const startOffset = m.index + m[0].indexOf('>') + 1;
    const startLine = code.slice(0, startOffset).split('\n').length;
    blocks.push({ lang, code: m[2], startLine });
  }
  return blocks;
}

function parseOne(parser, code, plugins, startLine) {
  return parser.parse(code, {
    sourceType: 'unambiguous',
    startLine,
    errorRecovery: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    allowImportExportEverywhere: true,
    plugins: [...plugins, 'decorators-legacy'],
  });
}

/**
 * @returns {Promise<{programs: object[], errors: string[]}>} một program mỗi khối script.
 */
export async function parseSource(code, filename, env) {
  const parser = await loadParser(env);
  const ext = path.extname(filename).toLowerCase();
  const units =
    ext === '.vue'
      ? extractVueScripts(code).map((b) => ({
          code: b.code,
          plugins: pluginsFor('.js', b.lang),
          startLine: b.startLine,
        }))
      : [{ code, plugins: pluginsFor(ext), startLine: 1 }];
  const programs = [];
  const errors = [];
  for (const u of units) {
    try {
      const ast = parseOne(parser, u.code, u.plugins, u.startLine);
      programs.push(ast.program);
      for (const e of ast.errors ?? []) errors.push(String(e.message ?? e));
    } catch (err) {
      errors.push(String(err.message));
    }
  }
  return { programs, errors };
}
