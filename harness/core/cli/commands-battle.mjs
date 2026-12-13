// CLI calibration modes share production checks and archive their measured results.
import { replayBattle } from '../battle/replay.mjs';
import { liveRepair } from '../battle/live.mjs';
import { saveBattleReport } from '../battle/report.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';

export const battleCommands = {
  async 'battle-test'(ctx) {
    if (ctx.args.live && ctx.args.replay) throw new HarnessError('USAGE', 'Choose --replay or --live');
    const root = ctx.projectRoot();
    const repair = ctx.args.live
      ? liveRepair({
          root,
          provider: ctx.args.provider,
          maxCostUsd: ctx.args['max-cost-usd'],
          env: ctx.env,
        })
      : undefined;
    const report = await replayBattle({ root, brainRoot: ctx.brainRoot(), repair });
    const artifacts = saveBattleReport(root, report, { env: ctx.env, config: ctx.config() });
    return { result: { ...report, artifacts }, exit: report.ok ? EXIT.OK : EXIT.FAIL };
  },
};
