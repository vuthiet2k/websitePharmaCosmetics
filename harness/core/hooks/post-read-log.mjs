// post-read-log (docs/05 §1.3): ghi đường dẫn tương đối của file đã Read vào reads.log (bằng chứng cho G09).
import path from 'node:path';
import { appendLine, isInside, toPosix } from '../util/fsx.mjs';
import { sessionFiles } from '../rules/session.mjs';

/**
 * @param {{tool_name:string, tool_input:object}} payload
 * @param {{root:string}} ctx
 * @returns {{logged:string|null}}
 */
export function logRead(payload, ctx) {
  if (!['Read', 'NotebookRead'].includes(payload.tool_name)) return { logged: null };
  const file = payload.tool_input?.file_path ?? payload.tool_input?.notebook_path;
  if (!file) return { logged: null };
  const abs = path.isAbsolute(file) ? file : path.join(ctx.root, file);
  if (!isInside(ctx.root, abs)) return { logged: null };
  const rel = toPosix(path.relative(ctx.root, abs));
  appendLine(sessionFiles(ctx.root).reads, rel);
  return { logged: rel };
}
