// Lệnh control plane (ADR-0012): fleet, pack, score, ui.
import path from 'node:path';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { readJson } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { fleetStatus, fleetOutdated, fleetAudit, fleetUpgrade } from '../fleet/index.mjs';
import { listPacks, loadPacks, checkPacks } from '../packs-loader.mjs';
import { brainVersionOf } from '../fleet/snapshot.mjs';
import { scoreRepo } from '../score/index.mjs';
import { startUi } from '../ui/server.mjs';
import { startControlPlane } from '../server/control-plane.mjs';
import { locateVaultDir } from '../memory/store.mjs';

/** Gốc dự án harness nếu có; score/ui vẫn chạy được ngoài dự án. */
function findRoot(ctx) {
  try {
    return ctx.projectRoot();
  } catch {
    return null;
  }
}

function vaultsOf(ctx) {
  const out = ctx.args.vault ? [path.resolve(ctx.cwd, String(ctx.args.vault))] : [];
  const root = findRoot(ctx);
  const v = root ? locateVaultDir(root, ctx.env) : null;
  if (v) out.push(path.dirname(path.dirname(v)));
  return out;
}

export const fleetCommands = {
  async fleet(ctx) {
    const [sub = 'status'] = ctx.args._;
    const opts = { brainRoot: ctx.brainRoot(), env: ctx.env, vaults: vaultsOf(ctx) };
    if (sub === 'status') return { result: fleetStatus(opts), exit: EXIT.OK };
    if (sub === 'outdated') {
      const list = fleetOutdated(opts);
      return { result: { outdated: list }, exit: list.length ? EXIT.FAIL : EXIT.OK };
    }
    if (sub === 'audit') {
      const r = fleetAudit(opts);
      return { result: r, exit: r.ok ? EXIT.OK : EXIT.FAIL };
    }
    if (sub === 'upgrade') {
      if (ctx.args.apply && ctx.args['dry-run']) throw new HarnessError('USAGE', 'Chọn --dry-run hoặc --apply');
      const r = await fleetUpgrade({ ...opts, apply: Boolean(ctx.args.apply) });
      const bad = r.results.some((x) => ['FAILED', 'UPGRADED_RED'].includes(x.status));
      return { result: r, exit: bad ? EXIT.FAIL : EXIT.OK };
    }
    throw new HarnessError('USAGE', 'haness fleet status | outdated | audit | upgrade --dry-run|--apply');
  },
  async pack(ctx) {
    const [sub = 'list'] = ctx.args._;
    const brainRoot = ctx.brainRoot();
    if (sub === 'list') return { result: { packs: listPacks(brainRoot) }, exit: EXIT.OK };
    if (sub === 'check') {
      const root = ctx.args.pack ? null : ctx.projectRoot();
      const packs = loadPacks(brainRoot, ctx.args.pack, root);
      const config = root ? ctx.config() : undefined;
      const adapter = ctx.args.adapter ?? (root ? readJson(projectPaths(root).project, {}).adapter : undefined);
      const r = checkPacks({ packs, adapter, specVersion: brainVersionOf(brainRoot), config });
      return { result: { packs: packs.map((p) => p.name), ...r }, exit: r.ok ? EXIT.OK : EXIT.FAIL };
    }
    throw new HarnessError('USAGE', 'haness pack list | check [--pack a,b] [--adapter x]');
  },
  async score(ctx) {
    const target = ctx.args._[0] ? path.resolve(ctx.cwd, ctx.args._[0]) : (findRoot(ctx) ?? ctx.cwd);
    const r = scoreRepo(target, { env: ctx.env });
    const min = ctx.args.min === undefined ? null : Number(ctx.args.min);
    return { result: { root: path.basename(target), ...r }, exit: min !== null && r.score < min ? EXIT.FAIL : EXIT.OK };
  },
  async ui(ctx) {
    const root = findRoot(ctx) ?? ctx.cwd;
    const port = ctx.args.port === undefined ? 4173 : Number(ctx.args.port);
    if (ctx.args.server) {
      const config = findRoot(ctx) ? ctx.config() : {};
      const srv = await startControlPlane({
        root,
        port,
        dbPath: ctx.args.db ? path.resolve(ctx.cwd, ctx.args.db) : undefined,
        jwtSecret: ctx.env.HANESS_JWT_SECRET,
        publicKeys: config.evidence?.publicKeys ?? {},
        githubSecret: ctx.env.HANESS_GITHUB_WEBHOOK_SECRET,
        sentrySecret: ctx.env.HANESS_SENTRY_WEBHOOK_SECRET,
      });
      process.stderr.write(`HANESS Enterprise Control Plane: ${srv.url}  (Ctrl+C để dừng)\n`);
      await new Promise((resolve) => {
        process.once('SIGINT', resolve);
        process.once('SIGTERM', resolve);
      });
      await srv.close();
      return { result: { stopped: srv.url, mode: 'server' }, exit: EXIT.OK };
    }
    const ui = await startUi({ root: findRoot(ctx), brainRoot: ctx.brainRoot(), env: ctx.env, port });
    process.stderr.write(`Mission Control: ${ui.url}  (Ctrl+C để dừng)\n`);
    await new Promise((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
    await ui.close();
    return { result: { stopped: ui.url }, exit: EXIT.OK };
  },
};
