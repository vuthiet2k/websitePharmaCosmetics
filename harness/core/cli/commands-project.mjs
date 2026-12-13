// Lệnh cấp dự án: init, preflight, relocate, upgrade, doctor.
import path from 'node:path';
import { EXIT } from '../util/cli.mjs';
import { initProject } from '../init.mjs';
import { runPreflight } from '../preflight.mjs';
import { relocate } from '../relocate.mjs';
import { upgradeProject } from '../upgrade.mjs';
import { doctor } from '../doctor.mjs';
import { findProjectRoot } from '../paths.mjs';
import { loadPacks } from '../packs-loader.mjs';
import { onboardProject } from '../onboard.mjs';

export const projectCommands = {
  async init(ctx) {
    const brainRoot = ctx.brainRoot();
    const packs = loadPacks(brainRoot, ctx.args.pack);
    const r = initProject({
      brainRoot,
      root: ctx.cwd,
      adapter: ctx.args.adapter,
      vaultId: ctx.args.vault,
      env: ctx.env,
      force: Boolean(ctx.args.force),
      packs,
    });
    return {
      result: {
        status: 'INITIALIZED',
        projectId: r.project.projectId,
        adapter: r.project.adapter,
        specVersion: r.lock.specVersion,
        written: r.written.length,
        conflicts: r.conflicts,
      },
      exit: EXIT.OK,
    };
  },
  async preflight(ctx) {
    const r = await runPreflight({ root: ctx.projectRoot(), env: ctx.env });
    const exit = { READY: EXIT.OK, RELOCATED: EXIT.HUMAN, ENVIRONMENT_BLOCKED: EXIT.ENV }[r.status];
    return { result: r, exit };
  },
  async relocate(ctx) {
    return { result: relocate({ root: ctx.projectRoot(), env: ctx.env, fork: Boolean(ctx.args.fork) }), exit: EXIT.OK };
  },
  async upgrade(ctx) {
    const brainRoot = ctx.brainRoot();
    const root = ctx.projectRoot();
    const r = await upgradeProject({
      brainRoot,
      root,
      dryRun: Boolean(ctx.args['dry-run']),
      force: Boolean(ctx.args.force),
      packs: loadPacks(brainRoot, ctx.args.pack, root),
    });
    return { result: r, exit: r.conflicts?.length ? EXIT.HUMAN : EXIT.OK };
  },
  async doctor(ctx) {
    const root = findProjectRoot(ctx.cwd, ctx.env);
    let brainRoot = null;
    try {
      brainRoot = ctx.brainRoot();
    } catch {
      brainRoot = null;
    }
    const r = await doctor({ root, env: ctx.env, brainRoot });
    return { result: { ...r, root: root ? path.basename(root) : null }, exit: r.ok ? EXIT.OK : EXIT.FAIL };
  },
  async onboard(ctx) {
    const r = onboardProject({
      brainRoot: ctx.brainRoot(),
      root: ctx.cwd,
      mode: ctx.args.mode ?? 'shadow',
      apply: Boolean(ctx.args.apply),
      adapter: ctx.args.adapter,
      env: ctx.env,
    });
    return { result: r, exit: EXIT.OK };
  },
};
