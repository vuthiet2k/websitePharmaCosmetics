// The CI command does not invoke a provider. Its trust root is supplied by the workflow's protected base SHA.
import path from 'node:path';
import { readJson } from '../util/fsx.mjs';
import { ciVerify } from '../forge/ci.mjs';
import { EXIT, HarnessError } from '../util/cli.mjs';

export const ciCommands = {
  async ci(ctx) {
    const [sub] = ctx.args._;
    if (sub !== 'verify' || !ctx.args.evidence || !ctx.args['base-commit'])
      throw new HarnessError('USAGE', 'ci verify --evidence file --base-commit <trusted-SHA> [--trust-store file]');
    const root = ctx.projectRoot();
    const result = await ciVerify({
      root,
      brainRoot: ctx.brainRoot(),
      baseCommit: ctx.args['base-commit'],
      env: ctx.env,
      document: readJson(path.resolve(ctx.cwd, ctx.args.evidence)),
      publicKeys: ctx.args['trust-store'] ? readJson(path.resolve(ctx.cwd, ctx.args['trust-store'])) : undefined,
    });
    return { exit: result.ok ? EXIT.OK : EXIT.FAIL, result };
  },
};
