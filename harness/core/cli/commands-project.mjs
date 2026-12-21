// Lệnh cấp dự án (Thin Kernel): init, preflight, relocate, upgrade, doctor, onboard, pack.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { readJson, exists } from '../util/fsx.mjs';
import { initProject, brainVersion } from '../init.mjs';
import { runPreflight } from '../preflight.mjs';
import { relocate } from '../relocate.mjs';
import { upgradeProject } from '../upgrade.mjs';
import { doctor } from '../doctor.mjs';
import { findProjectRoot, projectPaths } from '../paths.mjs';
import { listPacks, loadPacks, checkPacks } from '../packs-loader.mjs';
import { onboardProject } from '../onboard.mjs';
import { cliBrainRoot } from './context.mjs';

const OWN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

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
  async pack(ctx) {
    const [sub = 'list'] = ctx.args._;
    const brainRoot = cliBrainRoot(ctx.env) ?? OWN_ROOT;
    if (sub === 'list') return { result: { packs: listPacks(brainRoot) }, exit: EXIT.OK };
    if (sub === 'check') {
      const root = ctx.args.pack ? null : ctx.projectRoot();
      const packs = loadPacks(brainRoot, ctx.args.pack, root);
      const config = root ? ctx.config() : undefined;
      const adapter = ctx.args.adapter ?? (root ? readJson(projectPaths(root).project, {}).adapter : undefined);
      const specVersion = exists(path.join(brainRoot, 'VERSION')) ? brainVersion(brainRoot) : undefined;
      const r = checkPacks({ packs, adapter, specVersion, config });
      return { result: { packs: packs.map((p) => p.name), ...r }, exit: r.ok ? EXIT.OK : EXIT.FAIL };
    }
    throw new HarnessError('USAGE', 'haness pack list | check [--pack a,b] [--adapter x]');
  },
};
