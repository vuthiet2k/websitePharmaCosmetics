// Khung chung cho provider gọi CLI ngoài (Claude Code / Gemini CLI / Codex CLI): spawn có trần thời gian,
// kill cả cây khi quá hạn, lưu transcript, chuẩn hoá usage + verdict.
import { runWithTreeTimeout } from '../proc-utils.mjs';
import { classify } from '../error-classifier.mjs';
import { extractVerdict, saveTranscript, estimateCost, emptyUsage } from './base.mjs';

/**
 * @param {{name:string, bin:string, defaultModel:string, buildArgs:Function, parseOutput:Function}} spec
 * @param {{bin?:string, model?:string, extraArgs?:string[]}} options
 */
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
      const args = [...spec.buildArgs({ ...req, model }), ...(options.extraArgs ?? [])];
      const inherited = req.inheritEnv === false ? {} : process.env;
      const env = { ...inherited, ...(req.env ?? {}), HARNESS_ROLE: req.role === 'evaluator' ? 'planner' : req.role };
      const platform = req.executionPlatform ?? process.platform;
      const viaShell = platform === 'win32' && !/\.(exe|com)$/i.test(bin);
      const [cmd, argv] = viaShell ? [[bin, ...args].map(cmdQuote).join(' '), []] : [bin, args];
      const r = await (req.executor ?? runWithTreeTimeout)(cmd, argv, {
        cwd: req.cwd,
        env,
        input: req.prompt,
        timeoutMs: req.budget?.timeoutMs ?? 600000,
        pidFile: req.pidFile,
        label: `${spec.name}:${req.role}`,
        shell: viaShell,
      });
      const parsed = r.code === 0 || r.stdout ? safeParse(spec, r.stdout) : { text: '', usage: emptyUsage() };
      const usage = { ...emptyUsage(), ...parsed.usage };
      if (!parsed.costReported && !usage.costUsd) usage.costUsd = estimateCost(parsed.model ?? model, usage);
      const transcriptPath = req.sessionDir
        ? saveTranscript(req.sessionDir, req.label ?? `${spec.name}-${req.role}`, `${r.stdout}\n${r.stderr}`)
        : null;
      const failure = r.code === 0 ? null : classify(`${r.stderr}\n${r.stdout}`, r.code, { timedOut: r.timedOut });
      return {
        provider: spec.name,
        model: parsed.model ?? model,
        exitCode: r.code ?? -1,
        output: parsed.text,
        verdict: req.role === 'evaluator' ? extractVerdict(parsed.text) : null,
        usage,
        costReported: parsed.costReported === true,
        transcriptPath,
        durationMs: r.durationMs,
        timedOut: r.timedOut,
        failure,
        stderr: r.stderr.slice(-4000),
        sandbox: r.sandbox,
      };
    },
  };
}

// cmd.exe: bọc nháy kép khi có khoảng trắng/ký tự đặc biệt (.cmd/.bat shim của npm cần shell trên Windows).
export function cmdQuote(arg) {
  const s = String(arg);
  return /^[\w@%+=:,./\\-]+$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`;
}

function safeParse(spec, stdout) {
  try {
    return spec.parseOutput(stdout);
  } catch {
    return { text: stdout, usage: emptyUsage() };
  }
}
