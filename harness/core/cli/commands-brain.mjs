// Lệnh "bộ não tự tiến hoá" (ADR-0011): graph, telemetry, learn, route.
import { EXIT, HarnessError } from '../util/cli.mjs';
import { loadFeatureList } from '../state.mjs';
import { buildGraph } from '../graph/build.mjs';
import { loadGraph, queryGraph, QUERIES } from '../graph/query.mjs';
import { queryTelemetry, telemetryStats } from '../memory/telemetry.mjs';
import { learn } from '../learn/miner.mjs';
import { route } from '../router/index.mjs';

export const brainCommands = {
  async graph(ctx) {
    const root = ctx.projectRoot();
    const [sub, kind, ...rest] = ctx.args._;
    if (sub === 'build') {
      const g = await buildGraph(root, ctx.config(), ctx.env);
      return { result: queryGraph(g, 'stats'), exit: EXIT.OK };
    }
    if (sub === 'query') {
      const g = await loadGraph(root, ctx.config(), { rebuild: Boolean(ctx.args.rebuild), env: ctx.env });
      return { result: queryGraph(g, kind, rest.join(' ') || undefined), exit: EXIT.OK };
    }
    throw new HarnessError('USAGE', `haness graph build | query <${Object.keys(QUERIES).join('|')}> [arg]`);
  },
  async telemetry(ctx) {
    const root = ctx.projectRoot();
    if (ctx.args._[0] === 'list') {
      const filter = { provider: ctx.args.provider, risk: ctx.args.risk, taskType: ctx.args.type };
      return { result: { rows: await queryTelemetry(root, filter, { env: ctx.env }) }, exit: EXIT.OK };
    }
    return { result: await telemetryStats(root, { by: ctx.args.by ?? 'provider' }, { env: ctx.env }), exit: EXIT.OK };
  },
  async learn(ctx) {
    const r = await learn(ctx.projectRoot(), ctx.config(), { env: ctx.env });
    const { clusters, proposals, ...rest } = r;
    return {
      result: {
        ...rest,
        clusters: clusters.length,
        proposals: proposals.map((p) => ({
          id: p.id,
          type: p.type,
          counterfactual: p.counterfactual,
        })),
      },
      exit: EXIT.OK,
    };
  },
  async route(ctx) {
    const root = ctx.projectRoot();
    const id = ctx.args.task ?? ctx.args._[0];
    const task = loadFeatureList(root).tasks.find((t) => t.id === id);
    if (!task) throw new HarnessError('TASK_UNKNOWN', `Không có task ${id}`);
    const rows = await queryTelemetry(root, {}, { env: ctx.env });
    return { result: route({ task, config: ctx.config(), rows }), exit: EXIT.OK };
  },
};
