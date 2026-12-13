// Paid calibration is explicit opt-in. Every invocation receives a share of the remaining provider spend budget.
import { createProvider } from '../providers/index.mjs';
import { HarnessError } from '../util/cli.mjs';

export function liveRepair({ root, provider, maxCostUsd, env = process.env }) {
  const explicitValue = ['number', 'string'].includes(typeof maxCostUsd);
  const cap = explicitValue ? Number(maxCostUsd) : NaN;
  if (provider !== 'claude-code' || !Number.isFinite(cap) || cap <= 0) {
    throw new HarnessError('BATTLE_BUDGET', 'Live requires --provider claude-code and positive --max-cost-usd');
  }
  let spent = 0;
  return async (scenario, { attempt = 1, previous } = {}) => {
    const remaining = cap - spent;
    if (remaining <= 0) throw new HarnessError('BATTLE_BUDGET', 'Live calibration budget exhausted');
    const agent = createProvider(provider, {
      extraArgs: ['--max-budget-usd', String(remaining / 3), '--tools', '', '--disallowedTools', 'mcp__*'],
    });
    const result = await agent.run({
      role: 'planner',
      cwd: root,
      env,
      budget: { maxTurns: 1, timeoutMs: 120000 },
      prompt:
        `Repair this ${scenario.adapter} source to satisfy ${scenario.rule}. ` +
        'Do not access tools or change files. Return only a JSON object with one string field "source".\n' +
        scenario.fault +
        `\nAttempt: ${attempt}. Previous violations: ` +
        JSON.stringify(previous?.violations ?? []),
    });
    if (!result.costReported || !Number.isFinite(result.usage.costUsd) || result.usage.costUsd < 0) {
      throw new HarnessError('BATTLE_COST_UNKNOWN', 'CLI did not report a valid nonnegative spend estimate');
    }
    spent += result.usage.costUsd;
    if (spent > cap) throw new HarnessError('BATTLE_BUDGET', 'Provider reported spend above the configured ceiling');
    if (result.exitCode !== 0) throw new HarnessError('BATTLE_PROVIDER', result.stderr || result.output);
    const response = JSON.parse(result.output.replace(/^```(?:json)?\s*|\s*```$/g, '').trim());
    if (typeof response.source !== 'string' || !response.source.trim()) {
      throw new HarnessError('BATTLE_RESPONSE', 'Provider must return nonempty source');
    }
    return { source: response.source, costUsd: result.usage.costUsd };
  };
}
