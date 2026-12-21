// pre-edit-guard (docs/05 §1.1): áp luật lên NỘI DUNG SAU KHI SỬA. exit 0 cho phép, exit 2 chặn.
import fs from 'node:fs';
import path from 'node:path';
import { checkFile, formatViolations } from '../rules/index.mjs';
import { currentTask } from '../rules/session.mjs';
import { loadConfig } from '../config.mjs';
import { worktreeBootstrap, isHardLocked } from '../discipline.mjs';
import { appendLine, readJson } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { sessionFiles } from '../rules/session.mjs';

export function disciplineMode(root, env, config = loadConfig(root)) {
  return worktreeBootstrap(root, config) ? 'bootstrap' : 'strict';
}

export const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function applyEdit(text, oldStr, newStr, replaceAll) {
  if (oldStr === undefined || oldStr === null) return text;
  if (oldStr === '') return newStr + text;
  if (!text.includes(oldStr)) return null;
  return replaceAll ? text.split(oldStr).join(newStr) : text.replace(oldStr, () => newStr);
}

/** Tính nội dung trước/sau từ tool_input của Claude Code. */
export function computeContents(toolName, input, root) {
  const filePath = input.file_path ?? input.notebook_path ?? input.path;
  if (!filePath) return null;
  const abs = path.isAbsolute(filePath) ? filePath : path.join(root, filePath);
  const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  let after = before ?? '';
  if (toolName === 'Write') after = input.content ?? '';
  else if (toolName === 'Edit') after = applyEdit(after, input.old_string, input.new_string ?? '', input.replace_all);
  else if (toolName === 'MultiEdit') {
    for (const e of input.edits ?? []) {
      if (after === null) break;
      after = applyEdit(after, e.old_string, e.new_string ?? '', e.replace_all);
    }
  } else if (toolName === 'NotebookEdit') after = before ?? '';
  return { filePath, before, after: after ?? before ?? '' };
}

/**
 * @param {{tool_name:string, tool_input:object}} payload
 * @param {{root:string, config:object, env?:object}} ctx
 * @returns {Promise<{decision:'allow'|'block', reason?:string, violations:object[]}>}
 */
export async function checkEdit(payload, ctx) {
  if (!EDIT_TOOLS.has(payload.tool_name)) return { decision: 'allow', violations: [] };
  const contents = computeContents(payload.tool_name, payload.tool_input ?? {}, ctx.root);
  if (!contents) return { decision: 'allow', violations: [] };
  const env = ctx.env ?? process.env;
  const role = env.HARNESS_ROLE || 'builder';
  const task = ctx.task !== undefined ? ctx.task : currentTask(ctx.root);
  const result = await checkFile({ root: ctx.root, ...contents }, { config: ctx.config, role, task, env });
  const relative = path.relative(ctx.root, path.resolve(ctx.root, contents.filePath)).replaceAll(path.sep, '/');
  const mode = disciplineMode(ctx.root, env, ctx.config);
  // Preserve G07's controller-owned Spec-Test capability in strict projects; bootstrap never grants it.
  const dataPlane = Boolean(readJson(projectPaths(ctx.root).runState, null)?.stateRoot);
  const golden =
    mode === 'strict' &&
    dataPlane &&
    task?.risk === 'high' &&
    role === 'spec-test' &&
    relative.startsWith('tests/protected/');
  if (isHardLocked(relative) && !golden && !['human', 'harness'].includes(role)) {
    result.violations.push({ code: 'G08', message: `Vùng khoá cứng: ${relative}` });
  } else if (mode === 'bootstrap' && !isHardLocked(relative)) {
    const relaxAll = ctx.config?.discipline?.relaxContentInWorktree === true;
    const isSoft = (item) => (relaxAll ? item.code !== 'G04' : ['G08', 'G09'].includes(item.code));
    const warnings = result.violations.filter(isSoft);
    result.violations = result.violations.filter((item) => !warnings.includes(item));
    result.warnings.push(...warnings);
    for (const warning of warnings)
      appendLine(
        path.join(sessionFiles(ctx.root).dir, 'bootstrap-audit.jsonl'),
        JSON.stringify({
          at: new Date().toISOString(),
          file: relative,
          ...warning,
        }),
      );
  }
  if (!result.violations.length) return { decision: 'allow', violations: [], warnings: result.warnings };
  return {
    decision: 'block',
    reason: formatViolations(result.violations),
    violations: result.violations,
    warnings: result.warnings,
  };
}
