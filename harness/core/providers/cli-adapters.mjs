// Ba adapter CLI thật: Claude Code, Gemini CLI, Codex CLI. Chỉ khác ở argv và cách đọc output.
// Prompt luôn đi qua stdin (không qua argv) để an toàn quoting trên Windows cmd và không lộ trong danh sách tiến trình.
import { ROLE_TOOLS } from './base.mjs';

// Claude Code headless: -p, output JSON; KHÔNG dùng --bare / --dangerously-skip-permissions (bỏ qua hook — docs/04).
export const claudeCode = {
  name: 'claude-code',
  bin: 'claude',
  defaultModel: 'claude-sonnet',
  buildArgs({ role, model, budget }) {
    const args = [
      '-p',
      '--output-format',
      'json',
      '--permission-mode',
      'dontAsk',
      '--allowedTools',
      (ROLE_TOOLS[role] ?? ROLE_TOOLS.planner).join(','),
    ];
    if (budget?.maxTurns) args.push('--max-turns', String(budget.maxTurns));
    if (model && !['claude-sonnet', 'claude-opus', 'claude-haiku'].includes(model)) args.push('--model', model);
    return args;
  },
  parseOutput(stdout) {
    const data = JSON.parse(stdout.trim().split('\n').filter(Boolean).pop());
    const u = data.usage ?? {};
    return {
      text: data.result ?? '',
      model: data.model,
      costReported: Number.isFinite(data.total_cost_usd) && data.total_cost_usd >= 0,
      usage: {
        inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
        costUsd: data.total_cost_usd ?? 0,
      },
    };
  },
};

// Gemini CLI non-interactive: -p, --output-format json. Không có hook → L-Gate gánh toàn bộ (docs/04).
export const geminiCli = {
  name: 'gemini-cli',
  bin: 'gemini',
  defaultModel: 'gemini-pro',
  buildArgs({ role, model }) {
    const args = ['--output-format', 'json'];
    if (role === 'builder') args.push('--approval-mode', 'auto_edit');
    if (model && model.startsWith('gemini-') && model !== 'gemini-pro') args.push('-m', model);
    return args;
  },
  parseOutput(stdout) {
    const data = JSON.parse(stdout);
    const models = data.stats?.models ?? {};
    const first = Object.values(models)[0]?.tokens ?? {};
    return {
      text: data.response ?? '',
      model: Object.keys(models)[0],
      usage: { inputTokens: first.prompt ?? 0, outputTokens: first.candidates ?? 0, costUsd: 0 },
    };
  },
};

// Codex CLI: `codex exec --json` phát JSONL sự kiện; lấy agent message cuối + token usage.
export const codexCli = {
  name: 'codex-cli',
  bin: 'codex',
  defaultModel: 'gpt-5',
  buildArgs({ role, model }) {
    const sandbox = role === 'builder' ? 'workspace-write' : 'read-only';
    const args = ['exec', '--json', '--sandbox', sandbox];
    if (model && model !== 'gpt-5') args.push('-m', model);
    args.push('-');
    return args;
  },
  parseOutput(stdout) {
    let text = '';
    const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    for (const line of stdout.split('\n').filter((l) => l.trim().startsWith('{'))) {
      const ev = JSON.parse(line);
      const item = ev.item ?? ev.msg ?? {};
      if ((item.type === 'agent_message' || item.item_type === 'agent_message') && (item.text ?? item.message)) {
        text = item.text ?? item.message;
      }
      const u = ev.usage ?? item.usage ?? (ev.type === 'token_count' ? ev : null);
      if (u) {
        usage.inputTokens += u.input_tokens ?? 0;
        usage.outputTokens += u.output_tokens ?? 0;
      }
    }
    return { text, usage };
  },
};
