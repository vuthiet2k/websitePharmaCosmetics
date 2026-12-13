// Multi-Model Arena (Best-of-N) cho task high-assurance: mỗi ứng viên build trên worktree riêng (cùng base),
// chấm điểm tất định: verify (40) + mutation (25) + chất lượng diff (15) + evaluator (20). Hoà → ứng viên đầu.
import { verify } from '../verify/index.mjs';
import { startTask } from '../pipeline.mjs';
import { selectProfile } from '../profiles.mjs';
import { headCommit, diffLineCount, changedFiles } from '../verify/git.mjs';
import { isSourceFile, isTestFile } from '../rules/content-rules.mjs';
import { runMutation } from '../evidence/mutation.mjs';
import { validateVerdict } from '../providers/base.mjs';
import { createTaskWorktree, removeWorktree } from './worktree.mjs';
import { buildPrompt } from './prompts.mjs';
import { executeProvider } from './execution.mjs';

export function scoreCandidate({ verifyStatus, mutationScore, diffLines, warnings = 0, verdict }) {
  const v = verifyStatus === 'PASS' ? 40 : 0;
  const m = verifyStatus === 'PASS' ? Math.round((mutationScore ?? 0) * 25) : 0;
  const d = verifyStatus === 'PASS' ? 15 - (diffLines ?? 0) / 10 - Math.min(5, warnings) : 0;
  const e = verdict?.verdict === 'PASS' ? Math.round(20 * (verdict.confidence ?? 0.5)) : 0;
  return Number((v + m + Math.max(0, d) + e).toFixed(2));
}

export function pickWinner(results) {
  const ranked = results.map((r, i) => ({ ...r, i })).sort((a, b) => b.score - a.score || a.i - b.i);
  return ranked[0]?.verifyStatus === 'PASS' ? ranked[0] : null;
}

async function runCandidate(oc, task, base, cand, attempt) {
  const { root, config } = oc;
  const wt = createTaskWorktree(root, config, task.id, { suffix: cand.label, base });
  const { run } = startTask(root, task.id, { workRoot: wt.dir, config, runId: `${oc.runId}-${cand.label}` });
  const req = { role: 'builder', task, attempt, cwd: wt.dir, candidate: cand.label, env: oc.env, label: cand.label };
  const built = await executeProvider(oc, cand.provider, {
    ...req,
    prompt: buildPrompt('builder', { root: wt.dir, task, attempt }),
  });
  const report = await verify({
    root: wt.dir,
    mode: 'full',
    config,
    env: oc.env,
    runId: run.runId,
    taskId: task.id,
    profile: selectProfile(task, config).settings,
  });
  const changed = report.changed.filter((f) => isSourceFile(f, config) && !isTestFile(f, config));
  const mutation =
    report.status === 'PASS'
      ? await runMutation({
          root: wt.dir,
          config,
          files: changed,
          testCmd: config.commands?.test,
          env: oc.env,
          maxMutants: oc.maxMutants ?? 8,
        })
      : null;
  let verdict = null;
  if (report.status === 'PASS' && oc.providers.evaluator) {
    const prompt = buildPrompt('evaluator', { root: wt.dir, task, baseCommit: base, report });
    const ev = await executeProvider(oc, oc.providers.evaluator, {
      role: 'evaluator',
      task,
      attempt,
      cwd: wt.dir,
      candidate: cand.label,
      prompt,
      env: oc.env,
    });
    verdict = ev.verdict && !validateVerdict(ev.verdict).length ? ev.verdict : null;
  }
  const diffLines = diffLineCount(wt.dir, base, changedFiles(wt.dir, base));
  const warnings = report.gates.reduce((s, g) => s + (g.warnings?.length ?? 0), 0);
  const score = scoreCandidate({
    verifyStatus: report.status,
    mutationScore: mutation?.score,
    diffLines,
    warnings,
    verdict,
  });
  return {
    label: cand.label,
    provider: built.provider,
    model: built.model,
    usage: built.usage,
    dir: wt.dir,
    branch: wt.branch,
    verifyStatus: report.status,
    failedGates: report.gates.filter((g) => !['PASS', 'SKIP'].includes(g.status)).map((g) => `${g.name}: ${g.details}`),
    blocked: (built.events ?? []).filter((e) => e.type === 'blocked').map((e) => e.reason.slice(0, 200)),
    mutation,
    diffLines,
    verdict,
    score,
    head: headCommit(wt.dir),
  };
}

/**
 * @returns {Promise<{winner:object|null, results:object[]}>} winner giữ worktree; ứng viên thua bị dọn.
 */
export async function runArena(oc, task, { base, attempt = 1 }) {
  const results = [];
  results.push(...(await Promise.all(oc.arenaCandidates.map((c) => runCandidate(oc, task, base, c, attempt)))));
  const winner = pickWinner(results);
  for (const r of results)
    if (r !== winner && r.label !== winner?.label)
      removeWorktree(oc.root, r.dir, { branch: r.branch, deleteBranch: true });
  const summary = results.map(({ dir, ...r }) => r);
  oc.emit({
    type: 'arena',
    taskId: task.id,
    results: summary.map((r) => ({
      label: r.label,
      score: r.score,
      verify: r.verifyStatus,
      failed: r.failedGates,
      blocked: r.blocked,
      provider: r.provider,
      usage: r.usage,
    })),
    winner: winner?.label ?? null,
    winnerProvider: winner ? { name: winner.provider, model: winner.model } : null,
  });
  return { winner, results: summary };
}
