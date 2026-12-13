// Lệnh outer loop: `haness run` — chạy DAG task PLANNED (và nhập task đã được người duyệt).
// Provider theo config `providers.*`; `--scenario <file.json>` dùng Replay tất định cho mọi vai (offline).
import path from 'node:path';
import { EXIT, HarnessError } from '../util/cli.mjs';
import { createProvider } from '../providers/index.mjs';
import { runDag, exitForRun } from '../orchestrator/index.mjs';

export function providersFromConfig(config, { scenario, cwd }) {
  if (scenario) {
    const replay = createProvider('replay', { scenarioFile: path.resolve(cwd, scenario) });
    return { providers: { builder: replay, evaluator: replay, specTest: replay }, arena: [] };
  }
  const p = config.providers ?? {};
  const make = (name) => (name ? createProvider(name, p.options?.[name] ?? {}) : null);
  return {
    providers: { builder: make(p.builder ?? 'claude-code'), evaluator: make(p.evaluator), specTest: make(p.specTest) },
    arena: (p.arena ?? []).map(make),
  };
}

export const orchestratorCommands = {
  async run(ctx) {
    const role = ctx.env.HARNESS_ROLE ?? 'harness';
    if (!['harness', 'human'].includes(role)) {
      throw new HarnessError('ROLE_FORBIDDEN', `Vai ${role} không được chạy orchestrator`, { exit: EXIT.BLOCK });
    }
    const root = ctx.projectRoot();
    const config = ctx.config();
    const { providers, arena } = providersFromConfig(config, { scenario: ctx.args.scenario, cwd: ctx.cwd });
    const summary = await runDag({
      root,
      config,
      providers,
      arenaProviders: arena,
      env: ctx.env,
      maxParallel: ctx.args['max-parallel'] ? Number(ctx.args['max-parallel']) : undefined,
      maxMutants: ctx.args['max-mutants'] ? Number(ctx.args['max-mutants']) : undefined,
    });
    const { events, ...rest } = summary;
    return { result: rest, exit: exitForRun(summary) };
  },
};
