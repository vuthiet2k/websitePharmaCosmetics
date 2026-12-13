// Lệnh bộ nhớ & bảo trì: memory, archive, audit, mcp, hook.
import { EXIT, HarnessError } from '../util/cli.mjs';
import { readJson } from '../util/fsx.mjs';
import { search, reindex, locateVaultDir } from '../memory/store.mjs';
import { rebuildTelemetry } from '../memory/telemetry.mjs';
import { compact, archiveRun, archiveContext, flushSpool } from '../archiver.mjs';
import { audit } from '../memory-auditor.mjs';
import { startServer } from '../mcp/server.mjs';
import { dispatchHook, readStdin } from '../hooks/runner.mjs';
import { projectPaths } from '../paths.mjs';
import { cliVersion } from './context.mjs';

export const memoryCommands = {
  async memory(ctx) {
    const root = ctx.projectRoot();
    const [sub, ...rest] = ctx.args._;
    if (sub === 'search') {
      const q = rest.join(' ') || ctx.args.q;
      if (!q) throw new HarnessError('USAGE', 'haness memory search "<từ khoá>"');
      return { result: { results: await search(root, q, { limit: Number(ctx.args.limit ?? 10) }) }, exit: EXIT.OK };
    }
    if (sub === 'reindex') {
      const r = await reindex(root, { env: ctx.env });
      return { result: { ...r, telemetryRows: await rebuildTelemetry(root, { env: ctx.env }) }, exit: EXIT.OK };
    }
    throw new HarnessError('USAGE', 'haness memory search <q> | reindex');
  },
  async archive(ctx) {
    const root = ctx.projectRoot();
    const vaultDir = locateVaultDir(root, ctx.env);
    const actx = archiveContext(root, { vaultDir, config: ctx.config() });
    const out = { target: vaultDir ? 'vault' : 'spool' };
    if (ctx.args.flush) {
      if (!vaultDir) throw new HarnessError('VAULT_MISSING', 'VAULT_MISSING: không xả được spool', { exit: EXIT.ENV });
      out.flushed = flushSpool(root, vaultDir, readJson(projectPaths(root).project).projectId);
    }
    if (ctx.args.run) out.run = archiveRun(actx, String(ctx.args.run));
    if (ctx.args.compact || (!ctx.args.flush && !ctx.args.run)) out.compact = compact(actx);
    return { result: out, exit: EXIT.OK };
  },
  async audit(ctx) {
    const r = audit({ root: ctx.projectRoot(), config: ctx.config(), env: ctx.env });
    return { result: r, exit: r.ok ? EXIT.OK : EXIT.FAIL };
  },
  async mcp(ctx) {
    await startServer({ root: ctx.projectRoot(), env: ctx.env, version: cliVersion() });
    return { result: null, exit: EXIT.OK };
  },
  async hook(ctx) {
    const [name] = ctx.args._;
    const r = await dispatchHook(name, await readStdin(), { env: ctx.env, cwd: ctx.cwd });
    if (r.stderr) process.stderr.write(`${r.stderr}\n`);
    return { result: null, exit: r.code };
  },
};
