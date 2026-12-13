// pre-edit-guard (docs/05 §1.1): áp luật lên NỘI DUNG SAU KHI SỬA. exit 0 cho phép, exit 2 chặn.
import fs from 'node:fs';
import path from 'node:path';
import { checkFile, formatViolations } from '../rules/index.mjs';
import { currentTask } from '../rules/session.mjs';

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
  if (!result.violations.length) return { decision: 'allow', violations: [], warnings: result.warnings };
  return { decision: 'block', reason: formatViolations(result.violations), violations: result.violations };
}
