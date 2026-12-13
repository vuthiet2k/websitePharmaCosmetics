// Deterministic Replay Provider: phát lại kịch bản đã ghi (scenario JSON) như một agent thật tuân giao thức harness —
// mọi Read/Write/Edit đi qua đúng 4 hook thật (post-read-log, pre-edit-guard, stop-gate), discover chạy thật.
// Dùng cho E2E/DAG/Arena/Router offline 100%; không né logic thật nào của harness.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeText, ensureDir } from '../util/fsx.mjs';
import { dispatchHook } from '../hooks/runner.mjs';
import { discoverTask } from '../discover.mjs';
import { loadConfig } from '../config.mjs';
import { readText } from '../util/fsx.mjs';
import { appendEntry } from '../progress-format.mjs';
import { validateVerdict, saveTranscript, emptyUsage } from './base.mjs';

function stepFor(scenario, taskId, role, attempt, candidate) {
  const byTask = scenario.steps?.[taskId]?.[role];
  if (!byTask) return null;
  const list = candidate && !Array.isArray(byTask) ? byTask[candidate] : byTask;
  if (!Array.isArray(list) || !list.length) return null;
  return list[Math.min(attempt, list.length) - 1];
}

async function hook(name, payload, cwd, env) {
  return dispatchHook(name, { ...payload, cwd }, { env: { ...env, CLAUDE_PROJECT_DIR: cwd }, cwd });
}

async function runBuilder(step, req, events) {
  const env = { ...process.env, ...(req.env ?? {}), HARNESS_ROLE: req.role === 'spec-test' ? 'spec-test' : 'builder' };
  if (step.discover !== false) {
    try {
      await discoverTask(req.cwd, loadConfig(req.cwd), req.task.id, env);
      events.push({ type: 'discover', ok: true });
    } catch (err) {
      events.push({ type: 'discover', ok: false, error: err.message });
    }
  }
  for (const file of step.reads ?? req.task.uses ?? []) {
    await hook(
      'post-read-log',
      { tool_name: 'Read', tool_input: { file_path: path.join(req.cwd, file) } },
      req.cwd,
      env,
    );
    events.push({ type: 'read', file });
  }
  for (const edit of step.edits ?? []) {
    const input = { ...edit, file_path: path.join(req.cwd, edit.file_path) };
    const r = await hook('pre-edit-guard', { tool_name: edit.tool ?? 'Write', tool_input: input }, req.cwd, env);
    if (r.code === 2) {
      events.push({ type: 'blocked', file: edit.file_path, reason: r.stderr });
      continue;
    }
    applyEdit(input, edit.tool ?? 'Write');
    events.push({ type: 'edit', file: edit.file_path });
  }
  if (step.progress) {
    const progressFile = path.join(req.cwd, '.agent', 'progress.txt');
    const next = appendEntry(readText(progressFile, ''), {
      task: req.task.id,
      status: 'BUILT',
      at: req.now ?? new Date().toISOString(),
      summary: step.progress.summary,
      files: step.progress.files ?? [],
      gotchas: step.progress.gotchas,
      next: step.progress.next,
    });
    const r = await hook(
      'pre-edit-guard',
      { tool_name: 'Write', tool_input: { file_path: progressFile, content: next.text } },
      req.cwd,
      env,
    );
    if (r.code === 2) events.push({ type: 'blocked', file: '.agent/progress.txt', reason: r.stderr });
    else {
      writeText(progressFile, next.text);
      events.push({ type: 'progress', id: next.id });
    }
  }
  if (step.stop !== false) {
    const r = await hook('stop-gate', {}, req.cwd, env);
    events.push({ type: 'stop-gate', code: r.code, reason: r.stderr.slice(0, 2000) });
  }
}

function applyEdit(input, tool) {
  ensureDir(path.dirname(input.file_path));
  if (tool === 'Write') {
    fs.writeFileSync(input.file_path, input.content ?? '');
    return;
  }
  const before = fs.readFileSync(input.file_path, 'utf8');
  const edits = tool === 'MultiEdit' ? input.edits : [input];
  let text = before;
  for (const e of edits)
    text = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  fs.writeFileSync(input.file_path, text);
}

/**
 * @param {{scenario?:object, scenarioFile?:string, name?:string, model?:string}} options
 */
export function createReplayProvider(options = {}) {
  const scenario = options.scenario ?? readJson(options.scenarioFile);
  const name = options.name ?? scenario.provider ?? 'replay';
  const model = options.model ?? scenario.model ?? 'replay-1';
  return {
    name,
    model,
    kind: 'replay',
    async run(req) {
      const started = Date.now();
      const step = stepFor(scenario, req.task?.id, req.role, req.attempt ?? 1, req.candidate);
      const usage = { ...emptyUsage(), ...(step?.usage ?? scenario.usage ?? {}) };
      const events = [];
      let verdict = null;
      if (step?.envFailure) {
        return {
          provider: name,
          model,
          exitCode: 1,
          output: step.envFailure,
          verdict: null,
          usage,
          transcriptPath: null,
          durationMs: 0,
          failure: { code: 'NETWORK', kind: 'ENVIRONMENT' },
          events,
        };
      }
      if (req.role === 'builder' && step) await runBuilder(step, req, events);
      if (req.role === 'spec-test' && step)
        await runBuilder({ ...step, discover: false, stop: false }, { ...req, env: { ...req.env } }, events);
      if (req.role === 'evaluator' || req.role === 'planner') verdict = step?.verdict ?? null;
      if (verdict) {
        const errors = validateVerdict(verdict);
        if (errors.length)
          verdict = { verdict: 'REJECT', issues: errors, requiredRework: errors, confidence: 0, invalid: true };
      }
      const output = step?.output ?? (verdict ? JSON.stringify(verdict) : `replay: ${events.length} sự kiện`);
      const transcriptPath = req.sessionDir
        ? saveTranscript(
            req.sessionDir,
            req.label ?? `${name}-${req.role}`,
            events.map((e) => JSON.stringify(e)).join('\n'),
          )
        : null;
      return {
        provider: name,
        model,
        exitCode: step?.exitCode ?? 0,
        output,
        verdict,
        plan: step?.plan ?? null,
        usage,
        transcriptPath,
        durationMs: step?.durationMs ?? Date.now() - started,
        failure: null,
        events,
      };
    },
  };
}
