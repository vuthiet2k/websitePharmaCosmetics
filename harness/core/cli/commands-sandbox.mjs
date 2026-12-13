// CLI `haness sandbox check|build` — kiểm tra Docker daemon/image và dựng ảnh sandbox chuẩn.
import { EXIT, HarnessError } from '../util/cli.mjs';
import { checkSandbox, buildSandbox, DEFAULT_SANDBOX_IMAGE } from '../sandbox/docker-ops.mjs';

export const sandboxCommands = {
  async sandbox(ctx) {
    const [sub] = ctx.args._;
    const brainRoot = ctx.brainRoot();
    let configuredImage = DEFAULT_SANDBOX_IMAGE;
    try {
      configuredImage = ctx.config().sandbox?.image ?? DEFAULT_SANDBOX_IMAGE;
    } catch {
      // Allow running outside an initialized project.
    }
    if (sub === 'check') {
      const result = await checkSandbox({ brainRoot, image: ctx.args.image ?? configuredImage });
      return { exit: result.available ? EXIT.OK : EXIT.ENV, result };
    }
    if (sub === 'build') {
      const result = await buildSandbox({
        brainRoot,
        tag: ctx.args.tag ?? ctx.args.image ?? DEFAULT_SANDBOX_IMAGE,
        providerCli: ctx.args['provider-cli'] ?? '',
      });
      return { exit: result.ok ? EXIT.OK : EXIT.FAIL, result };
    }
    throw new HarnessError('USAGE', 'sandbox check [--image img] | build [--tag img] [--provider-cli pkg]');
  },
};
