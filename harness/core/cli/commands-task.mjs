// Lệnh theo task: task (add/plan/list/adopt/rescope), discover, verify, risk-gate, approve, commit.
import { readJson } from '../util/fsx.mjs';
import path from 'node:path';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { addTasks, loadFeatureList, transition, getTask } from '../state.mjs';
import { discoverAll, discoverTask } from '../discover.mjs';
import { verify, exitCodeFor } from '../verify/index.mjs';
import { evaluateRisk } from '../risk-gate.mjs';
import { approve } from '../approve.mjs';
import { commitTask, recordChecks, checksFromVerify } from '../committer.mjs';
import { buildVerifyContext } from '../verify/context.mjs';
import { startTask, finishTask } from '../pipeline.mjs';
import { buildGraph } from '../graph/build.mjs';
import { queryGraph } from '../graph/query.mjs';

// Vai agent không được đổi trạng thái/commit qua CLI (P2): chỉ harness/người.
function requireHarness(ctx) {
  const role = ctx.env.HARNESS_ROLE ?? 'harness';
  if (!['harness', 'human'].includes(role)) {
    throw new HarnessError('ROLE_FORBIDDEN', `Vai ${role} không được đổi trạng thái task`, { exit: EXIT.BLOCK });
  }
}

const USAGE =
  'haness task list | add <file.json> | plan|start|finish|show <id>' +
  ' | adopt <id> --commit <sha>[,<sha>|a..b] [--note ..]' +
  ' | rescope <id> [--files a,b] [--uses x,y] [--compact-criteria] [--note ..] (adopt/rescope: HARNESS_ROLE=human)';

export const taskCommands = {
  async task(ctx) {
    const root = ctx.projectRoot();
    const [sub, arg] = ctx.args._;
    if (['add', 'plan', 'start', 'finish'].includes(sub)) requireHarness(ctx);
    if (sub === 'list')
      return { result: { tasks: loadFeatureList(root).tasks.map(({ history, ...t }) => t) }, exit: EXIT.OK };
    if (sub === 'add') {
      if (!arg) throw new HarnessError('USAGE', 'task add requires a plan file');
      const data = readJson(path.resolve(ctx.cwd, arg));
      const tasks = Array.isArray(data) ? data : data.tasks;
      addTasks(root, tasks);
      return { result: { added: tasks.map((t) => t.id) }, exit: EXIT.OK };
    }
    if (sub === 'plan') {
      const t = transition(root, arg, 'PLANNED', { config: ctx.config(), actor: 'harness' });
      return { result: { id: t.id, status: t.status, risk: t.risk }, exit: EXIT.OK };
    }
    if (sub === 'start') {
      const r = startTask(root, arg, { config: ctx.config() });
      return {
        result: { id: arg, status: r.task.status, attempt: r.run.attempt, profile: r.profile.name },
        exit: EXIT.OK,
      };
    }
    if (sub === 'finish') {
      const r = await finishTask(root, arg, { config: ctx.config(), env: ctx.env });
      return { result: { id: arg, ...r, exit: undefined }, exit: r.exit };
    }
    if (sub === 'show') return { result: getTask(root, arg), exit: EXIT.OK };
    if (sub === 'adopt') {
      const { commit, note } = ctx.args;
      const commits = commit === true ? [] : commit;
      // Nạp muộn: kernel mỏng của dự án con không mang theo core/orchestrator.
      const { adoptTask } = await import('../task-adopt.mjs');
      const r = adoptTask(root, arg, { env: ctx.env, commits, note, config: ctx.config() });
      const { task, ...rest } = r;
      return { result: { id: task.id, status: task.status, commit: task.commit, ...rest }, exit: EXIT.OK };
    }
    if (sub === 'rescope') {
      const { files, uses, note } = ctx.args;
      const compactCriteria = ctx.args['compact-criteria'] === true;
      // Nạp muộn như adopt: kernel mỏng cũ của dự án con có thể chưa có module này.
      const { rescopeTask } = await import('../task-rescope.mjs');
      const opts = { env: ctx.env, files, uses, note, compactCriteria, config: ctx.config() };
      const { task, ...rest } = rescopeTask(root, arg, opts);
      return { result: { id: task.id, status: task.status, risk: task.risk, ...rest }, exit: EXIT.OK };
    }
    throw new HarnessError('USAGE', USAGE);
  },
  async discover(ctx) {
    const root = ctx.projectRoot();
    if (ctx.args.task) return { result: await discoverTask(root, ctx.config(), ctx.args.task, ctx.env), exit: EXIT.OK };
    const caps = await discoverAll(root, ctx.config(), ctx.env);
    const graph = await buildGraph(root, ctx.config(), ctx.env);
    return { result: { files: Object.keys(caps.files).length, graph: queryGraph(graph, 'stats') }, exit: EXIT.OK };
  },
  async verify(ctx) {
    const root = ctx.projectRoot();
    const report = await verify({ root, mode: ctx.args.mode ?? 'full', env: ctx.env, taskId: ctx.args.task });
    if (ctx.args.record && report.taskId) recordChecks(root, report.taskId, checksFromVerify(report));
    return { result: report, exit: exitCodeFor(report) };
  },
  async 'risk-gate'(ctx) {
    const root = ctx.projectRoot();
    const config = ctx.config();
    const task = getTask(root, ctx.args.task);
    const files = ctx.args.files
      ? String(ctx.args.files).split(',')
      : buildVerifyContext({ root, config, taskId: task.id }).builderChanged.map((c) => c.path);
    const r = evaluateRisk(task, files, config);
    return { result: r, exit: r.status === 'COMMITTABLE' ? EXIT.OK : EXIT.HUMAN };
  },
  async approve(ctx) {
    const [taskId] = ctx.args._;
    const r = approve(ctx.projectRoot(), taskId, {
      env: ctx.env,
      by: ctx.args.by,
      role: ctx.args.role,
      note: ctx.args.note,
      decision: ctx.args.reject ? 'reject' : 'approve',
    });
    return { result: { id: r.task.id, status: r.task.status, approval: r.approval, quorum: r.quorum }, exit: EXIT.OK };
  },
  async commit(ctx) {
    requireHarness(ctx);
    const [taskId] = ctx.args._;
    const root = ctx.projectRoot();
    const res = commitTask(root, taskId, { env: ctx.env });
    try {
      await buildGraph(root, ctx.config(), ctx.env);
    } catch {
      // Non-code repos or minimal fixtures may skip graph refresh.
    }
    return { result: res, exit: EXIT.OK };
  },
};
