// CLI `haness audit-pack create|verify` and `haness bench --replay|--live` (ADR-0023).
import path from 'node:path';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { readJson } from '../util/fsx.mjs';
import { loadSigningKey } from '../evidence/keys.mjs';
import { createAuditPack, verifyAuditPack } from '../compliance/audit-pack.mjs';
import { runBench } from '../bench/index.mjs';

export const enterpriseCommands = {
  async 'audit-pack'(ctx) {
    const [sub, target] = ctx.args._;
    if (sub === 'create') {
      const root = ctx.projectRoot();
      const config = ctx.config();
      const outDir = path.resolve(ctx.cwd, ctx.args.out ?? `.agent/state/audit-pack-${Date.now()}`);
      let signer = null;
      if (ctx.args['key-id'] || config.evidence?.signingKeyId || ctx.env.HANESS_SIGNING_KEY) {
        signer = loadSigningKey({
          env: ctx.env,
          keyId: ctx.args['key-id'] ?? config.evidence?.signingKeyId,
          trustStore: config.evidence?.publicKeys,
        });
      }
      const trustStore = ctx.args['trust-store']
        ? readJson(path.resolve(ctx.cwd, ctx.args['trust-store']))
        : config.evidence?.publicKeys;
      const result = createAuditPack({
        root,
        from: ctx.args.from ?? null,
        to: ctx.args.to ?? null,
        pack: ctx.args.pack ?? 'soc2-audit',
        outDir,
        signer,
        trustStore,
      });
      return { exit: EXIT.OK, result };
    }
    if (sub === 'verify') {
      if (!target) throw new HarnessError('USAGE', 'audit-pack verify <dir> [--trust-store file]');
      const trustStore = ctx.args['trust-store'] ? readJson(path.resolve(ctx.cwd, ctx.args['trust-store'])) : {};
      const result = verifyAuditPack({
        dir: path.resolve(ctx.cwd, target),
        trustStore,
        requireSignature: Boolean(ctx.args['require-signature']),
        allowUnattestedCommits: !ctx.args['strict-zero-bypass'],
      });
      return { exit: result.ok ? EXIT.OK : EXIT.FAIL, result };
    }
    throw new HarnessError(
      'USAGE',
      'audit-pack create --out <dir> [--pack soc2-audit] | verify <dir> --trust-store <file>',
    );
  },
  async bench(ctx) {
    const mode = ctx.args.live ? 'live' : 'replay';
    const result = await runBench({
      mode,
      root: ctx.cwd,
      provider: ctx.args.provider,
      maxCostUsd: ctx.args['max-cost-usd'],
      env: ctx.env,
    });
    return { exit: EXIT.OK, result };
  },
};
