// Ba adapter CLI thật: Claude Code, Gemini CLI, Codex CLI. Chỉ khác ở argv và cách đọc output.
// Prompt luôn đi qua stdin (không qua argv) để an toàn quoting trên Windows cmd và không lộ trong danh sách tiến trình.
import { ROLE_TOOLS } from './base.mjs';
import { VALID_EFFORTS } from '../router/reasoning.mjs';

// Ghi số token cache chỉ khi CLI có báo (telemetry phân biệt "không báo" với 0).
// cachedTokens là tập con của inputTokens; cacheCreationTokens đứng riêng, không cộng vào inputTokens.
function addCacheUsage(usage, cacheRead, cacheCreation) {
  if (Number.isFinite(cacheRead)) usage.cachedTokens = (usage.cachedTokens ?? 0) + cacheRead;
  if (Number.isFinite(cacheCreation)) usage.cacheCreationTokens = (usage.cacheCreationTokens ?? 0) + cacheCreation;
  return usage;
}

// Claude Code headless: -p, output JSON; KHÔNG dùng --bare / --dangerously-skip-permissions (bỏ qua hook — docs/04).
export const claudeCode = {
  name: 'claude-code',
  bin: 'claude',
  defaultModel: 'claude-sonnet',
  buildArgs({ role, model, budget, settingSources }) {
    const allowed = (ROLE_TOOLS[role] ?? ROLE_TOOLS.planner).map((tool) => (tool === 'Bash' ? 'Bash(*)' : tool));
    const args = ['-p', '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', allowed.join(',')];
    const sources = settingSources ?? process.env.HANESS_CLAUDE_SETTING_SOURCES ?? 'project';
    if (typeof sources === 'string' && sources.trim() && sources.trim().toLowerCase() !== 'none') {
      args.push('--setting-sources', sources.trim());
    }
    if (budget?.maxTurns) args.push('--max-turns', String(budget.maxTurns));
    if (model && !['claude-sonnet', 'claude-opus', 'claude-haiku'].includes(model)) args.push('--model', model);
    return args;
  },
  parseOutput(stdout) {
    const data = JSON.parse(stdout.trim().split('\n').filter(Boolean).pop());
    const u = data.usage ?? {};
    let text = data.result ?? '';
    if (!text && data.subtype === 'error_max_turns') {
      text = `Hết giới hạn lượt (${data.num_turns ?? '?'} turns) trước khi kịp hoàn tất sửa code.`;
    }
    const usage = {
      inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      outputTokens: u.output_tokens ?? 0,
      costUsd: data.total_cost_usd ?? 0,
    };
    return {
      text,
      model: data.model,
      costReported: Number.isFinite(data.total_cost_usd) && data.total_cost_usd >= 0,
      usage: addCacheUsage(usage, u.cache_read_input_tokens, u.cache_creation_input_tokens),
    };
  },
};

function parseGeminiStream(lines) {
  let text = '';
  let model;
  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  for (const line of lines) {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof ev.response === 'string') text = ev.response;
    else if (typeof ev.content === 'string' && ev.role === 'assistant') text += ev.content;
    else if (typeof ev.result === 'string') text = ev.result;
    const models = ev.stats?.models ?? {};
    const firstKey = Object.keys(models)[0];
    if (firstKey) {
      model = firstKey;
      const t = models[firstKey]?.tokens ?? {};
      usage.inputTokens = t.prompt ?? usage.inputTokens;
      usage.outputTokens = t.candidates ?? usage.outputTokens;
      if (Number.isFinite(t.cached)) usage.cachedTokens = t.cached;
    } else if (ev.stats?.input_tokens || ev.stats?.output_tokens) {
      usage.inputTokens = ev.stats.input_tokens ?? usage.inputTokens;
      usage.outputTokens = ev.stats.output_tokens ?? usage.outputTokens;
      if (Number.isFinite(ev.stats.cached)) usage.cachedTokens = ev.stats.cached;
    }
  }
  return { text, model, usage };
}

// Gemini CLI non-interactive: mặc định bật stream-json (tắt bằng streamJson: false hoặc HANESS_GEMINI_STREAM_JSON=0).
export const geminiCli = {
  name: 'gemini-cli',
  bin: 'gemini',
  defaultModel: 'gemini-pro',
  buildArgs({ role, model, streamJson }) {
    const useStream = streamJson ?? process.env.HANESS_GEMINI_STREAM_JSON !== '0';
    const args = ['--output-format', useStream ? 'stream-json' : 'json'];
    if (role === 'builder') args.push('--approval-mode', 'auto_edit');
    if (model && model.startsWith('gemini-') && model !== 'gemini-pro') args.push('-m', model);
    return args;
  },
  parseOutput(stdout) {
    const lines = String(stdout ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('{'));
    if (lines.length > 1) return parseGeminiStream(lines);
    const data = JSON.parse(stdout);
    const models = data.stats?.models ?? {};
    const first = Object.values(models)[0]?.tokens ?? {};
    const usage = { inputTokens: first.prompt ?? 0, outputTokens: first.candidates ?? 0, costUsd: 0 };
    return { text: data.response ?? '', model: Object.keys(models)[0], usage: addCacheUsage(usage, first.cached) };
  },
};

// Codex exec is non-interactive: disable approval prompts while retaining each role's sandbox.
// `--json` emits JSONL events; keep the final agent message and token usage.
export const codexCli = {
  name: 'codex-cli',
  bin: 'codex',
  defaultModel: 'gpt-5',
  buildArgs({ role, model, reasoningEffort }) {
    const sandbox = role === 'builder' ? 'workspace-write' : 'read-only';
    const args = ['exec', '--json', '--sandbox', sandbox, '--config', 'approval_policy="never"'];
    if (VALID_EFFORTS.includes(reasoningEffort)) args.push('--config', `model_reasoning_effort="${reasoningEffort}"`);
    if (model && model !== 'gpt-5') args.push('-m', model);
    args.push('-');
    return args;
  },
  parseOutput(stdout) {
    let text = '';
    const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    for (const line of stdout.split('\n').filter((l) => l.trim().startsWith('{'))) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      const item = ev.item ?? ev.msg ?? {};
      if ((item.type === 'agent_message' || item.item_type === 'agent_message') && (item.text ?? item.message)) {
        text = item.text ?? item.message;
      }
      const u = ev.usage ?? item.usage ?? (ev.type === 'token_count' ? ev : null);
      if (u) {
        usage.inputTokens += u.input_tokens ?? 0;
        usage.outputTokens += u.output_tokens ?? 0;
        addCacheUsage(usage, u.cached_input_tokens);
      }
    }
    return { text, usage };
  },
};
