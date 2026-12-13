// Compilation writes a plan only after all semantic questions are resolved; ambiguous specs leave no partial output.
import path from 'node:path';
import { readText, writeJson, isInside } from '../util/fsx.mjs';
import { compileSpec } from '../spec-compiler/index.mjs';
import { loadProtocol, validateDoc } from '../schema/index.mjs';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { matchAny } from '../util/glob.mjs';

export const specCommands = {
  async spec(ctx) {
    const [sub, file] = ctx.args._;
    if (sub !== 'compile' || !file) throw new HarnessError('USAGE', 'spec compile <spec.md> [--out plan.json]');
    const root = ctx.projectRoot();
    const text = readText(path.resolve(ctx.cwd, file));
    const input = text.trimStart().startsWith('{') ? JSON.parse(text) : text;
    const result = await compileSpec(root, input, ctx.config(), { env: ctx.env });
    if (!result.ok) return { exit: EXIT.HUMAN, result };
    const errors = validateDoc(loadProtocol(ctx.brainRoot()), 'compiled-plan.schema.json', result.plan);
    if (errors.length) throw new HarnessError('PLAN_SCHEMA', 'Compiled plan violates OHP', { details: errors });
    const output = path.resolve(root, ctx.args.out ?? 'plan.json');
    if (!isInside(root, output)) throw new HarnessError('PLAN_SCOPE', 'Plan output must stay inside the project');
    const relative = path.relative(root, output).split(path.sep).join('/');
    if (matchAny(relative, ctx.config().protectedPaths) && !relative.startsWith('.agent/state/plans/'))
      throw new HarnessError('PLAN_SCOPE', 'Compiled plans cannot overwrite protected project files');
    writeJson(output, result.plan);
    return { exit: EXIT.OK, result: { ...result, file: relative } };
  },
};
