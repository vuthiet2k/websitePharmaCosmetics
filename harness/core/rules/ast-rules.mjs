// Luật dựa trên AST: G06 (ternary lồng), G11 (hardcode literal). So sánh trước/sau: chỉ chặn khi xấu đi.
import { matchAny } from '../util/glob.mjs';
import { parsePolyglot, isPolyglotFile } from '../ast/polyglot.mjs';
import { analyzeSyntax } from '../ast/semantic-rules.mjs';
import { isTestFile } from './content-rules.mjs';

async function analyze(text, relPath, env) {
  if (!text) return { nested: [], literals: { count: 0, lines: [], mockVars: [] }, errors: [] };
  return analyzeSyntax(await parsePolyglot(text, relPath, env));
}

function isStaticData(relPath, config) {
  const roots = config.sourceRoots?.staticData ?? [];
  return roots.some((r) => relPath.startsWith(r.endsWith('/') ? r : `${r}/`) || matchAny(relPath, [r]));
}

export async function checkAstRules(relPath, before, after, config, env) {
  if (!isPolyglotFile(relPath)) return { violations: [], warnings: [] };
  const sourceExt = config.fileTypes?.sourceExt ?? [];
  if (!sourceExt.some((e) => relPath.toLowerCase().endsWith(e))) return { violations: [], warnings: [] };
  const [prev, next] = await Promise.all([analyze(before, relPath, env), analyze(after, relPath, env)]);
  const violations = [];
  const warnings = next.errors.length ? [`Không parse trọn ${relPath}: ${next.errors[0]}`] : [];
  if (config.rules?.noNestedTernary !== false && next.nested.length > prev.nested.length) {
    const line = next.nested[next.nested.length - 1].line;
    violations.push({ code: 'G06', line, message: `Ternary lồng nhau (dòng ${line}) — dùng if/else hoặc map tra cứu` });
  }
  const pragma = config.exemptions?.pragma ?? 'harness-allow';
  const exempt =
    isTestFile(relPath, config) ||
    isStaticData(relPath, config) ||
    new RegExp(`${pragma}\\s+[A-Z0-9, ]*\\bG11\\b`).test(after);
  const threshold = config.rules?.hardcodeLiteralThreshold;
  if (!exempt && threshold) {
    const grew = next.literals.count > prev.literals.count;
    if (next.literals.count >= threshold && grew) {
      violations.push({
        code: 'G11',
        line: next.literals.lines[0],
        message:
          `${next.literals.count} literal dữ liệu (≥ ${threshold}) — ` +
          'dữ liệu thuộc sourceRoots.staticData, gọi qua service',
      });
    }
    const newMocks = next.literals.mockVars.filter((m) => !prev.literals.mockVars.some((p) => p.name === m.name));
    for (const m of newMocks) {
      violations.push({
        code: 'G11',
        line: m.line,
        message: `Biến dữ liệu giả "${m.name}" trong code chạy thật (dòng ${m.line})`,
      });
    }
  }
  return { violations, warnings };
}
