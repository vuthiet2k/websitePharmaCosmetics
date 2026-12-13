// CLI `haness`: điều phối lệnh. JSON 1 dòng ra stdout (--pretty để in đẹp); exit code chuẩn docs/06.
import { parseArgs, emit, EXIT } from '../util/cli.mjs';
import { makeContext, cliVersion } from './context.mjs';
import { projectCommands } from './commands-project.mjs';
import { taskCommands } from './commands-task.mjs';
import { memoryCommands } from './commands-memory.mjs';
import { orchestratorCommands } from './commands-orchestrator.mjs';
import { brainCommands } from './commands-brain.mjs';
import { fleetCommands } from './commands-fleet.mjs';
import { battleCommands } from './commands-battle.mjs';
import { evidenceCommands } from './commands-evidence.mjs';
import { forgeCommands } from './commands-forge.mjs';
import { ciCommands } from './commands-ci.mjs';
import { sandboxCommands } from './commands-sandbox.mjs';
import { healingCommands } from './commands-heal.mjs';
import { specCommands } from './commands-spec.mjs';
import { enterpriseCommands } from './commands-enterprise.mjs';

const registry = {
  ...projectCommands,
  ...taskCommands,
  ...memoryCommands,
  ...orchestratorCommands,
  ...brainCommands,
  ...fleetCommands,
  ...battleCommands,
  ...evidenceCommands,
  ...forgeCommands,
  ...ciCommands,
  ...sandboxCommands,
  ...specCommands,
  ...healingCommands,
  ...enterpriseCommands,
};

export function registerCommands(extra) {
  Object.assign(registry, extra);
}

export const HELP = `haness <lệnh> [tuỳ chọn] — Local Agent Harness CLI

Dự án:   init [--adapter x] [--vault id] [--pack p] · onboard [--mode shadow|warn|enforce] [--apply] · preflight · relocate [--fork] · upgrade [--dry-run] · doctor
Task:    task list|add <file>|plan|start|finish|show <id> · discover [--task id]
         verify [--mode fast|full] [--task id] [--record]
         risk-gate --task id · approve <id> [--reject] [--note ..] (HARNESS_ROLE=human) · commit <id>
Outer loop: run [--scenario replay.json] [--max-parallel n] — DAG song song, merge queue, evidence
Bộ nhớ:  memory search <q>|reindex · archive [--compact] [--flush] [--run id] · audit
Tự học:  graph build|query <kind> [arg] · telemetry [list] [--by f] · learn · route --task id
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
  if (!command || command === 'help' || args.help)
    return { exit: EXIT.OK, result: { help: HELP, commands: Object.keys(registry) } };
  const handler = registry[command];
  if (!handler)
    return { exit: EXIT.FAIL, result: { error: 'UNKNOWN_COMMAND', message: `Lệnh không biết: ${command}` } };
  const ctx = makeContext({ cwd, env, args });
  try {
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
