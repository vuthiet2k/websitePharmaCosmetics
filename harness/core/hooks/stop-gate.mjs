// stop-gate (docs/05 §1.4): chạy verify fast khi agent định dừng. Chặn tối đa stopGateMaxBlocks lần.
import { readJson, writeJson } from '../util/fsx.mjs';
import { sessionFiles } from '../rules/session.mjs';
import { verify } from '../verify/index.mjs';

/**
 * @param {{root:string, config:object, env?:object, verifyFn?:Function}} ctx
 * @returns {Promise<{decision:'allow'|'block', reason?:string, blocks:number}>}
 */
export async function onStop(ctx) {
  const files = sessionFiles(ctx.root);
  const max = ctx.config.budget?.stopGateMaxBlocks ?? 3;
  const state = readJson(files.stopBlocks, { blocks: 0 });
  const report = await (ctx.verifyFn ?? verify)({ root: ctx.root, mode: 'fast', config: ctx.config, env: ctx.env });
  if (report.status === 'PASS') {
    writeJson(files.stopBlocks, { blocks: 0 });
    return { decision: 'allow', blocks: 0 };
  }
  if (report.status === 'ENVIRONMENT_BLOCKED') {
    return { decision: 'allow', blocks: state.blocks, reason: 'ENVIRONMENT_BLOCKED — dừng và báo người (P10)' };
  }
  if (state.blocks >= max) {
    writeJson(files.stopBlocks, { blocks: 0, exhaustedAt: new Date().toISOString() });
    return { decision: 'allow', blocks: state.blocks, reason: `Đã chặn ${max} lần — chuyển cho outer loop xử lý` };
  }
  const blocks = state.blocks + 1;
  writeJson(files.stopBlocks, { blocks });
  const failed = report.gates.filter((g) => g.status === 'FAIL');
  const summary = failed
    .map((g) => `- ${g.name}: ${g.details}\n${g.tail ?? ''}`)
    .join('\n')
    .slice(0, 4000);
  return { decision: 'block', blocks, reason: `[GUARDRAIL STOP ${blocks}/${max}] verify fast chưa xanh:\n${summary}` };
}
