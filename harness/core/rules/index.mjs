// Bộ luật chung cho hook (chặn sớm) và verify content-check (chốt cuối) — một nguồn logic, không trôi dạt.
import { resolveTarget, checkG13, checkG01G02, checkG07, checkG08 } from './path-rules.mjs';
import { addedLines, checkG03, checkG04, checkG05, checkG10, checkG12 } from './content-rules.mjs';
import { checkAstRules } from './ast-rules.mjs';
import { checkG09 } from './session.mjs';
import { checkLearnedPatterns } from './learned-patterns.mjs';

/**
 * @param {{root:string, filePath:string, before:string|null, after:string}} input
 * @param {{config:object, role?:string, task?:object|null, env?:object, skip?:string[], session?:boolean}} ctx
 * @returns {Promise<{violations:Array<{code:string,message:string,line?:number}>, warnings:string[],
 *   relPath:string|null}>}
 */
export async function checkFile(input, ctx) {
  const { config } = ctx;
  const role = ctx.role ?? 'builder';
  const skip = new Set(ctx.skip ?? []);
  const target = resolveTarget(input.root, input.filePath);
  const g13 = checkG13(target, config);
  if (g13.length || !target) return { violations: g13, warnings: [], relPath: null };
  const relPath = target.rel;
  const isNew = input.before === null || input.before === undefined;
  const before = input.before ?? '';
  const after = input.after ?? '';
  const added = addedLines(before, after);
  const raw = [
    ...checkG01G02(relPath, isNew, config),
    ...checkG07(relPath, role, config),
    ...(ctx.task ? checkG08(relPath, ctx.task, config) : []),
    ...(role === 'builder' && ctx.task && ctx.session !== false ? checkG09(input.root, ctx.task) : []),
    ...checkG03(relPath, after, isNew, config),
    ...checkG04(relPath, before, after, config),
    ...checkG05(relPath, added, config),
    ...checkG10(relPath, added, config),
    ...checkG12(relPath, added, config),
  ];
  const ast = await checkAstRules(relPath, before, after, config, ctx.env);
  raw.push(...ast.violations);
  raw.push(...(await checkLearnedPatterns(relPath, before, after, config, ctx.env, input.root)));
  const active = raw.filter((v) => !skip.has(v.code));
  const warnings = [
    ...ast.warnings,
    ...active.filter((v) => v.severity === 'warn').map((v) => `[${v.code}] ${v.message}`),
  ];
  const violations = active.filter((v) => v.severity !== 'warn');
  return { violations, warnings, relPath };
}

export function formatViolations(violations) {
  return violations.map((v) => `[GUARDRAIL ${v.code}] ${v.message}`).join('\n');
}
