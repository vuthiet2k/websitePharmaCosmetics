// Khung chung cho provider gọi CLI ngoài (Claude Code / Gemini CLI / Codex CLI): spawn có trần thời gian,
// kill cả cây khi quá hạn, lưu transcript, chuẩn hoá usage + verdict.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { runWithTreeTimeout } from '../proc-utils.mjs';
import { classify } from '../error-classifier.mjs';
import { extractVerdict, saveTranscript, estimateCost, emptyUsage } from './base.mjs';

const WATCHED_ITEMS = new Set(['command_execution', 'file_change', 'tool_call']);

function isTurnEvent(line) {
  if (!line.startsWith('{')) return false;
  try {
    const ev = JSON.parse(line);
    if (ev.type === 'turn.completed' || ev.type === 'tool_call' || ev.type === 'tool_use') return true;
    const itemType = ev.item?.type ?? ev.msg?.type;
    return ev.type === 'item.completed' && WATCHED_ITEMS.has(itemType);
  } catch {
    return false;
  }
}

function createTurnWatchdog(maxTurns, downstream, controller) {
  let pending = '';
  let turns = 0;
  let exceeded = false;
  const onStdout = (chunk) => {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk ?? '');
    const lines = (pending + text).split(/\r?\n/);
    pending = lines.pop() ?? '';
    for (const raw of lines) {
      if (!isTurnEvent(raw.trim())) continue;
      turns += 1;
      if (turns > maxTurns && !exceeded) {
        exceeded = true;
        controller.abort();
      }
    }
    downstream?.(chunk);
  };
  return { onStdout, exceeded: () => exceeded };
}

export function createCliProvider(spec, options = {}) {
  const bin = options.bin ?? process.env[`HANESS_${spec.name.toUpperCase().replace(/-/g, '_')}_BIN`] ?? spec.bin;
  const model = options.model ?? spec.defaultModel;
  return {
    name: spec.name,
    model,
    kind: 'cli',
    buildArgs: (req) => spec.buildArgs({ ...req, model }),
    /**
     * @param {{role:string, prompt:string, cwd:string, env?:object, budget?:{timeoutMs?:number, maxTurns?:number},
     *   sessionDir?:string, label?:string, pidFile?:string}} req
     */
    async run(req) {
      let args = [...spec.buildArgs({ ...req, model }), ...(options.extraArgs ?? [])];
      const inherited = req.inheritEnv === false ? {} : process.env;
      const env = { ...inherited, ...(req.env ?? {}), HARNESS_ROLE: req.role === 'evaluator' ? 'planner' : req.role };
      // Có người nghe log trực tiếp: đặt sẵn session-id rồi đọc transcript Claude Code tự ghi theo từng bước.
      let stopTail = () => {};
      const useTail = Boolean(req.onStdout && spec.name === 'claude-code');
      if (useTail) {
        const sessionId = randomUUID();
        args = [...args, '--session-id', sessionId];
        stopTail = tailTranscript({ file: transcriptFile(req.cwd, sessionId, env), onLine: req.onStdout });
      }
      const maxTurns =
        spec.name !== 'claude-code' && Number.isInteger(req.budget?.maxTurns) && req.budget.maxTurns > 0
          ? req.budget.maxTurns
          : 0;
      const wdCtrl = maxTurns ? new AbortController() : null;
      const wd = wdCtrl ? createTurnWatchdog(maxTurns, req.onStdout, wdCtrl) : null;
      let signal = req.signal;
      if (wdCtrl) signal = req.signal ? AbortSignal.any([req.signal, wdCtrl.signal]) : wdCtrl.signal;
      const stdoutCb = wd?.onStdout ?? req.onStdout;
      let timeoutMs = req.budget?.timeoutMs ?? 600000;
      const geminiBuffered = spec.name === 'gemini-cli' && !args.includes('stream-json');
      if (geminiBuffered && maxTurns > 0) timeoutMs = Math.min(timeoutMs, maxTurns * 25000);
      const platform = req.executionPlatform ?? process.platform;
      const viaShell = platform === 'win32' && !/\.(exe|com)$/i.test(bin);
      const [cmd, argv] = viaShell ? [[bin, ...args].map(cmdQuote).join(' '), []] : [bin, args];
      const r = await (req.executor ?? runWithTreeTimeout)(cmd, argv, {
        cwd: req.cwd,
        env,
        input: req.prompt,
        timeoutMs,
        pidFile: req.pidFile,
        label: `${spec.name}:${req.role}`,
        shell: viaShell,
        signal,
        onStdout: stdoutCb,
        onStderr: req.onStderr,
      }).finally(stopTail);
      const parsed = r.code === 0 || r.stdout ? safeParse(spec, r.stdout) : { text: '', usage: emptyUsage() };
      const usage = { ...emptyUsage(), ...parsed.usage };
      if (!parsed.costReported && !usage.costUsd) usage.costUsd = estimateCost(parsed.model ?? model, usage);
      const transcriptPath = req.sessionDir
        ? saveTranscript(req.sessionDir, req.label ?? `${spec.name}-${req.role}`, `${r.stdout}\n${r.stderr}`)
        : null;
      const turnStopped = Boolean(wd?.exceeded());
      let failure = null;
      if (turnStopped) {
        const message = `Vượt giới hạn ${maxTurns} lượt (${spec.name})`;
        failure = { code: 'TURN_LIMIT_EXCEEDED', kind: 'BUDGET', message };
      } else if (r.code !== 0) {
        failure = classify(`${r.stderr}\n${r.stdout}`, r.code, { timedOut: r.timedOut });
      }
      return {
        provider: spec.name,
        model: parsed.model ?? model,
        exitCode: turnStopped ? 1 : (r.code ?? -1),
        output: parsed.text,
        verdict: req.role === 'evaluator' ? extractVerdict(parsed.text) : null,
        usage,
        costReported: parsed.costReported === true,
        transcriptPath,
        durationMs: r.durationMs,
        timedOut: r.timedOut || turnStopped,
        failure,
        stderr: r.stderr.slice(-4000),
        sandbox: r.sandbox,
      };
    },
  };
}

// cmd.exe: bọc nháy kép khi có khoảng trắng, dấu phẩy, dấu bằng hoặc ký tự đặc biệt.
// cmd.exe tách tham số theo `,` và `=`.
export function cmdQuote(arg) {
  const s = String(arg);
  return /^[\w@%+:./\\-]+$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`;
}

function safeParse(spec, stdout) {
  try {
    return spec.parseOutput(stdout);
  } catch {
    return { text: stdout, usage: emptyUsage() };
  }
}

// Claude transcript fallback complements stdout; unavailable files never interrupt the provider.
const POLL_MS = 1000;
const MAX_READ = 256 * 1024;

/** File transcript Claude Code dùng cho một cwd (mọi ký tự không phải chữ/số thành '-'). */
export function transcriptFile(cwd, sessionId, env = process.env) {
  const configDir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const folder = path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-');
  return path.join(configDir, 'projects', folder, `${sessionId}.jsonl`);
}

export function tailTranscript({ file, onLine, pollMs = POLL_MS }) {
  let offset = 0;
  let pending = '';
  const decoder = new StringDecoder('utf8');
  const emit = (line) => {
    try {
      onLine(line);
    } catch {
      /* Observers cannot discard subsequent transcript lines. */
    }
  };
  const readNew = () => {
    try {
      const size = fs.statSync(file).size;
      if (size <= offset) return;
      const length = Math.min(size - offset, MAX_READ);
      const buffer = Buffer.alloc(length);
      const fd = fs.openSync(file, 'r');
      try {
        fs.readSync(fd, buffer, 0, length, offset);
      } finally {
        fs.closeSync(fd);
      }
      offset += length;
      const lines = (pending + decoder.write(buffer)).split('\n');
      pending = lines.pop();
      for (const line of lines) if (line.trim()) emit(`${line}\n`);
    } catch {
      /* file chưa có hoặc người nghe lỗi: thử lại ở nhịp sau */
    }
  };
  const timer = setInterval(readNew, pollMs);
  timer.unref?.();
  return () => {
    clearInterval(timer);
    while (fs.existsSync(file) && offset < fs.statSync(file).size) {
      const before = offset;
      readNew();
      if (before === offset) break;
    }
    const rest = pending + decoder.end();
    if (rest.trim()) emit(`${rest}\n`);
  };
}
