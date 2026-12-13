// Native PR lifecycle. Remote publication occurs only when the caller explicitly passes --publish.
import path from 'node:path';
import { readJson } from '../util/fsx.mjs';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { createGitHub } from '../forge/github.mjs';
import { syncPullRequest, collectReviewRework } from '../forge/tasks.mjs';
import { loadActive } from '../orchestrator/worktree.mjs';
import { getTask } from '../state.mjs';
import { selectProfile } from '../profiles.mjs';
import { collectEvidence } from '../orchestrator/finalize.mjs';
import { runDag } from '../orchestrator/index.mjs';
import { providersFromConfig } from './commands-orchestrator.mjs';

export const forgeCommands = {
  async pr(ctx) {
    const [sub, taskId] = ctx.args._;
    if (!['open', 'sync', 'rework'].includes(sub) || !taskId)
      throw new HarnessError('USAGE', 'pr open|sync|rework <taskId> [--publish] [--evidence file]');
    if (!['harness', 'human'].includes(ctx.env.HARNESS_ROLE ?? 'harness'))
      throw new HarnessError('ROLE_FORBIDDEN', 'PR lifecycle requires the host controller');
    const root = ctx.projectRoot();
    const config = ctx.config();
    const forge = createGitHub(config.forge ?? {}, ctx.env);
    let run = null;
    if (sub === 'rework') {
      const review = await collectReviewRework({ root, taskId, forge, config });
      if (!review.changed) return { exit: EXIT.OK, result: { changed: false, comments: [] } };
      const { providers, arena } = providersFromConfig(config, { cwd: ctx.cwd });
      run = await runDag({ root, config, env: ctx.env, providers, arenaProviders: arena, resumeTaskId: taskId });
      const status = run.tasks[taskId];
      if (!['COMMITTABLE', 'AWAITING_HUMAN_APPROVAL', 'DONE'].includes(status))
        return { exit: EXIT.FAIL, result: { ok: false, status, detail: run.results[taskId]?.detail } };
    }
    let document;
    if (ctx.args.evidence) document = readJson(path.resolve(ctx.cwd, ctx.args.evidence));
    else {
      const task = getTask(root, taskId);
      const wt = loadActive(root, taskId);
      if (!wt) throw new HarnessError('WORKTREE_REQUIRED', 'Pass --evidence or retain the active task worktree');
      const evidence = await collectEvidence(
        {
          root,
          config,
          env: ctx.env,
          specVersion: readJson(path.join(root, '.agent/harness.lock.json')).specVersion,
          runId: `PR-${Date.now()}`,
        },
        task,
        wt,
        selectProfile(task, config),
      );
      document = evidence.document;
    }
    const result = await syncPullRequest({
      root,
      taskId,
      forge,
      config,
      document,
      publish: Boolean(ctx.args.publish),
      open: sub === 'open',
    });
    return { exit: EXIT.OK, result: { ...result, reworked: sub === 'rework', status: run?.tasks[taskId] } };
  },
};
