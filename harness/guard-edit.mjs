// guard-edit.mjs — quyết định cho hook pre-edit-guard: tính nội dung sau sửa rồi áp G01–G12.
import fs from 'node:fs';
import path from 'node:path';
import { checkContent, checkPath, checkScope } from './content-rules.mjs';
import { readJson, relPath } from './paths.mjs';

/** Dựng nội dung sau khi áp tool Write/Edit/MultiEdit; null nếu không tính được. */
export function contentAfter(toolName, input, before) {
  if (toolName === 'Write') return input.content ?? '';
  if (toolName === 'NotebookEdit') return null;
  const edits = toolName === 'MultiEdit' ? input.edits ?? [] : [input];
  let text = before ?? '';
  for (const e of edits) {
    if (e.old_string === undefined) continue;
    text = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  }
  return text;
}

/** Trả về { allow, violations }. role 'human' bỏ qua G01 (người sửa tay qua HARNESS_ROLE=human). */
export function decideEdit({ root, config, toolName, input, role = 'builder', readFile = fs.readFileSync }) {
  const file = input.file_path ?? input.notebook_path;
  if (!file) return { allow: true, violations: [] };
  const rel = relPath(root, file);
  if (rel === null) return { allow: true, violations: [] };
  let before = null;
  try {
    before = readFile(path.resolve(root, file), 'utf8');
  } catch {
    before = null;
  }
  const isNew = before === null;
  const violations = [...checkPath(config, rel, { isNew, role })];
  const runState = readJson(path.join(root, '.agent', 'state', 'run-state.json'));
  violations.push(...checkScope(config, rel, runState));
  const after = contentAfter(toolName, input, before);
  if (after !== null) violations.push(...checkContent(config, rel, after, before));
  return { allow: violations.length === 0, violations };
}

export function formatBlock(violations) {
  return ['[GUARDRAIL] Thao tác bị chặn:', ...violations.map((v) => `- ${v.rule}: ${v.msg}`),
    'Sửa đúng chỗ theo luật trong CLAUDE.md; không tìm đường vòng qua shell.'].join('\n');
}
