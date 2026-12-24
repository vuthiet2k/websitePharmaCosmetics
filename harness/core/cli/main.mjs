// CLI `haness`: điều phối lệnh Thin Kernel tĩnh + nạp lười Control Plane từ brainRoot.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exists } from '../util/fsx.mjs';
import { parseArgs, emit, EXIT, HarnessError } from '../util/cli.mjs';
import { makeContext, cliVersion } from './context.mjs';
import { projectCommands } from './commands-project.mjs';
import { taskCommands } from './commands-task.mjs';
import { memoryCommands } from './commands-memory.mjs';
import { evidenceCommands } from './commands-evidence.mjs';
import { sandboxCommands } from './commands-sandbox.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const registry = {
  ...projectCommands,
  ...taskCommands,
  ...memoryCommands,
  ...evidenceCommands,
  ...sandboxCommands,
};

const CONTROL_LOADERS = [
  ['commands-orchestrator.mjs', 'orchestratorCommands', ['run', 'roadmap']],
  ['commands-brain.mjs', 'brainCommands', ['graph', 'telemetry', 'learn', 'route', 'metrics']],
  ['commands-fleet.mjs', 'fleetCommands', ['fleet', 'score', 'ui']],
  ['commands-battle.mjs', 'battleCommands', ['battle-test']],
  ['commands-forge.mjs', 'forgeCommands', ['pr']],
  ['commands-ci.mjs', 'ciCommands', ['ci']],
  ['commands-heal.mjs', 'healingCommands', ['heal']],
  ['commands-spec.mjs', 'specCommands', ['spec']],
  ['commands-enterprise.mjs', 'enterpriseCommands', ['audit-pack', 'bench']],
];

const CONTROL_COMMANDS = Object.fromEntries(
  CONTROL_LOADERS.flatMap(([file, exportName, keys]) => keys.map((k) => [k, { file, exportName }])),
);

async function loadControlHandler(command, ctx) {
  const spec = CONTROL_COMMANDS[command];
  if (!spec) return null;
  const local = path.join(HERE, spec.file);
  const target = exists(local) ? local : path.join(ctx.brainRoot(), 'core', 'cli', spec.file);
  if (!exists(target))
    throw new HarnessError('CONTROL_PLANE_MISSING', `Thiếu module control plane: ${spec.file}`, { exit: EXIT.ENV });
  const mod = await import(pathToFileURL(target).href);
  return mod[spec.exportName]?.[command] ?? null;
}

export function registerCommands(extra) {
  Object.assign(registry, extra);
}

export const HELP = `haness <lệnh> [tuỳ chọn] — Local Agent Harness CLI

Dự án:   init [--adapter x] [--vault id] [--pack p] · onboard [--mode shadow|warn|enforce]
         [--apply] · preflight · relocate [--fork] · upgrade [--dry-run] · doctor
Task:    task list|add <file>|plan|start|finish|show <id> · discover [--task id]
         task adopt <id> --commit <sha>[,sha|a..b] [--note ..] (HARNESS_ROLE=human)
         task rescope <id> [--files a,b] [--uses x,y] [--compact-criteria] [--note ..] — sửa phạm vi,
         gộp tiêu chí trùng ý (HARNESS_ROLE=human)
         verify [--mode fast|full] [--task id] [--record]
         risk-gate --task id · approve <id> [--reject] [--note ..] (HARNESS_ROLE=human) · commit <id>
Outer loop: run [--scenario replay.json] [--max-parallel n] — DAG song song, merge queue, evidence
Bộ nhớ:  memory search <q>|reindex · archive [--compact] [--flush] [--run id] · audit
Tự học:  graph build|query <kind> [arg] · telemetry [list] [--by f] · learn · route --task id
         metrics interruptions [--last 5] — tỷ lệ làm phiền (EC-1.5)
Fleet:   fleet status|outdated|audit|upgrade --dry-run|--apply · pack list|check · score [dir] [--min n]
         ui [--port 4173] [--server] — Mission Control / Enterprise Control Plane
Tích hợp: mcp (stdio) · hook <tên> (stdin JSON)
Đo kiểm: battle-test --replay | bench --replay | --live --provider claude-code --max-cost-usd <n>
Kiểm toán: audit-pack create|verify <dir> [--pack soc2-audit|pci-dss|fintech-strict]
Chứng thực: keygen [--key-id id] · key list|rotate|revoke · evidence sign|verify <file> [--trust-store keys.json]
Sandbox: sandbox check|build [--tag img] [--provider-cli pkg]
Production: heal ingest <file> | heal run <incidentId> | spec compile <spec.md>
GitHub: pr open|sync|rework <taskId> [--publish] · ci verify --evidence file --base-commit SHA
Chung:   --pretty · --root <dir> · --version`;

/**
 * @returns {Promise<{exit:number, result:any}>}
 */
export async function runCli(argv, { cwd = process.cwd(), env = process.env } = {}) {
  const args = parseArgs(argv);
  const [command, ...rest] = args._;
  args._ = rest;
  if (args.version || command === 'version') return { exit: EXIT.OK, result: { version: cliVersion() } };
  if (!command || command === 'help' || args.help) {
    const commands = [...new Set([...Object.keys(registry), ...Object.keys(CONTROL_COMMANDS)])];
    return { exit: EXIT.OK, result: { help: HELP, commands } };
  }
  if (!registry[command] && !CONTROL_COMMANDS[command])
    return { exit: EXIT.FAIL, result: { error: 'UNKNOWN_COMMAND', message: `Lệnh không biết: ${command}` } };
  const ctx = makeContext({ cwd, env, args });
  try {
    const handler = registry[command] ?? (await loadControlHandler(command, ctx));
    if (!handler)
      return { exit: EXIT.FAIL, result: { error: 'UNKNOWN_COMMAND', message: `Lệnh không biết: ${command}` } };
    return await handler(ctx);
  } catch (err) {
    const exit = err.exit ?? (err.code ? EXIT.FAIL : EXIT.INTERNAL);
    return { exit, result: { error: err.code ?? 'INTERNAL', message: err.message, details: err.details } };
  }
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const { exit, result } = await runCli(argv);
  if (result !== null && result !== undefined) {
    if (result.help && args.pretty !== true && !args.json) process.stdout.write(`${result.help}\n`);
    else emit(result, { pretty: Boolean(args.pretty) });
  }
  process.exitCode = exit;
}
