// Cổng architecture (docs/05 §2.3): biên module + vòng import trên đồ thị AST của file nguồn Builder đã đổi.
import { checkArchitecture } from '../../evidence/architecture.mjs';
import { isSourceFile } from '../../rules/content-rules.mjs';

export const meta = { name: 'architecture', defaultEnabled: true, modes: ['fast', 'full'] };

export async function run(ctx) {
  const files = ctx.builderChanged.filter((c) => !c.deleted && isSourceFile(c.path, ctx.config)).map((c) => c.path);
  const r = await checkArchitecture({ root: ctx.root, config: ctx.config, files, env: ctx.env });
  if (r.status === 'SKIP') return { status: 'SKIP', details: 'architecture.boundaries rỗng' };
  if (r.status === 'PASS') return { status: 'PASS', details: `${files.length} file, ${r.edges} import` };
  return {
    status: 'FAIL',
    details: `${r.violations.length} vi phạm biên kiến trúc`,
    tail: r.violations.map((v) => `${v.file}${v.line ? `:${v.line}` : ''} ${v.message}`).join('\n'),
  };
}
