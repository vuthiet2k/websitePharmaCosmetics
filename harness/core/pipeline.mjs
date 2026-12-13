// Pipeline 1 task (docs/03 §3, ADR-0008): start (PLANNED→BUILDING + run-state) và
// finish (cổng tĩnh → test → evaluator → risk). Dùng chung cho CLI (`haness task start|finish`)
// và orchestrator DAG. Mọi chuyển trạng thái đi qua state.mjs.
import fs from 'node:fs';
import { readJson, writeJson, nowIso, newRunId, hashFile } from './util/fsx.mjs';
import { HarnessError, EXIT } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { loadConfig } from './config.mjs';
import { getTask, transition, featureListHashFile } from './state.mjs';
import { sessionFiles } from './rules/session.mjs';
import { headCommit } from './verify/git.mjs';
import { verify } from './verify/index.mjs';
import { buildVerifyContext } from './verify/context.mjs';
import { evaluateRisk } from './risk-gate.mjs';
import { selectProfile } from './profiles.mjs';
import { recordChecks, checksFromVerify } from './committer.mjs';
import { errorSignature } from './error-classifier.mjs';
import { approvalContext } from './governance/context.mjs';
import { quorumStatus } from './governance/quorum.mjs';

const FRESH_SESSION = ['discovery', 'reads', 'stopBlocks', 'verdict', 'brief'];
const STARTABLE = [
  'PLANNED',
  'BUILDING',
  'STATIC_GATE',
  'TESTING',
  'EVALUATING',
  'COMMITTABLE',
  'AWAITING_HUMAN_APPROVAL',
  'ENVIRONMENT_BLOCKED',
];

/**
 * Bắt đầu attempt: PLANNED/… → BUILDING (BUILDING sẵn — sau FAIL/REJECT — thì giữ nguyên attempt đã tăng),
 * phiên sạch, baseCommit = HEAD của workRoot. workRoot ≠ root: worktree (data plane) nhận ảnh chụp task (ADR-0006).
 */
export function startTask(root, taskId, opts = {}) {
  const { config = loadConfig(root), runId = newRunId(), rework, workRoot = root } = opts;
  const before = getTask(root, taskId);
  if (!STARTABLE.includes(before.status))
    throw new HarnessError('TRANSITION_INVALID', `${taskId} đang ${before.status}`);
  const task =
    before.status === 'BUILDING'
      ? before
      : transition(root, taskId, 'BUILDING', { config, evidence: { runId }, patch: rework ? { rework } : undefined });
  const files = sessionFiles(workRoot);
  for (const k of FRESH_SESSION) fs.rmSync(files[k], { force: true });
  const profile = selectProfile(task, config);
  const run = { taskId, attempt: task.attempts, runId, baseCommit: headCommit(workRoot), profile: profile.name };
  run.startedAt = nowIso();
  if (workRoot !== root) {
    const { history, ...snapshot } = task;
    run.task = snapshot;
    run.stateRoot = 'main';
    const featureList = projectPaths(workRoot).featureList;
    if (fs.existsSync(featureList)) writeJson(featureListHashFile(workRoot), { hash: hashFile(featureList) });
  }
  writeJson(projectPaths(workRoot).runState, run);
  return { task, run, profile };
}

function readVerdict(root, taskId) {
  const file = sessionFiles(root).verdict;
  const v = readJson(file, null);
  return v && v.taskId === taskId ? { verdict: v, file } : null;
}

function step(root, taskId, to, evidence) {
  return transition(root, taskId, to, { evidence });
}

async function staticAndTests(root, task, run, opts) {
  const report = await verify({
    root: opts.workRoot,
    mode: 'full',
    config: opts.config,
    env: opts.env ?? {},
    runId: run.runId,
    taskId: task.id,
    profile: selectProfile(task, opts.config).settings,
  });
  recordChecks(root, task.id, checksFromVerify(report));
  if (report.status !== 'PASS') return { report, ok: false };
  step(root, task.id, 'STATIC_GATE', { runId: run.runId });
  step(root, task.id, 'TESTING', { runId: run.runId });
  step(root, task.id, 'EVALUATING', { runId: run.runId });
  return { report, ok: true };
}

/**
 * Hoàn tất attempt hiện tại. Kết quả: FAIL (về BUILDING chờ sửa) | ENVIRONMENT_BLOCKED | EVALUATOR_PENDING |
 * REJECTED (về BUILDING) | COMMITTABLE | AWAITING_HUMAN_APPROVAL.
 */
export async function finishTask(root, taskId, opts = {}) {
  const config = opts.config ?? loadConfig(root);
  const workRoot = opts.workRoot ?? root;
  const run = readJson(projectPaths(workRoot).runState, null);
  let task = getTask(root, taskId);
  if (!run || run.taskId !== taskId)
    throw new HarnessError('NO_RUN', `${taskId} chưa start (haness task start ${taskId})`);
  let report = null;
  if (task.status === 'BUILDING') {
    const r = await staticAndTests(root, task, run, { ...opts, config, workRoot });
    report = r.report;
    if (!r.ok) {
      if (report.status === 'ENVIRONMENT_BLOCKED') {
        step(root, taskId, 'ENVIRONMENT_BLOCKED', { runId: run.runId, gates: failing(report).map((g) => g.name) });
        return { status: 'ENVIRONMENT_BLOCKED', report, exit: EXIT.ENV };
      }
      const signature = errorSignature(
        failing(report)
          .map((g) => `${g.name}\n${g.tail ?? g.details}`)
          .join('\n'),
      );
      transition(root, taskId, 'BUILDING', {
        evidence: {
          runId: run.runId,
          verdict: 'FAIL',
          gates: failing(report).map((g) => g.name),
          details: failing(report).map((g) => String(g.details ?? '').slice(0, 300)),
          signature,
        },
      });
      return { status: 'FAIL', report, signature, exit: EXIT.FAIL };
    }
    task = getTask(root, taskId);
  }
  if (task.status !== 'EVALUATING') throw new HarnessError('TRANSITION_INVALID', `${taskId} đang ${task.status}`);
  const profile = selectProfile(task, config);
  if (profile.settings.evaluator === false) recordChecks(root, taskId, { evaluator: 'SKIP' });
  else {
    const got = readVerdict(workRoot, taskId);
    if (!got) return { status: 'EVALUATOR_PENDING', report, exit: EXIT.HUMAN, profile: profile.name };
    fs.rmSync(got.file, { force: true });
    recordChecks(root, taskId, { evaluator: got.verdict.verdict });
    if (got.verdict.verdict !== 'PASS') {
      const rework = (got.verdict.requiredRework ?? []).join('; ') || 'Evaluator REJECT';
      transition(root, taskId, 'BUILDING', {
        evidence: { runId: run.runId, verdict: 'REJECT', issues: (got.verdict.issues ?? []).slice(0, 10) },
        patch: { rework },
        config,
      });
      return { status: 'REJECTED', verdict: got.verdict, exit: EXIT.FAIL };
    }
  }
  step(root, taskId, 'RISK_CHECK', { runId: run.runId });
  const changed =
    report?.changed ?? buildVerifyContext({ root: workRoot, config, taskId }).builderChanged.map((c) => c.path);
  const risk = evaluateRisk(getTask(root, taskId), changed, config);
  const snapshot = approvalContext(root, taskId, { workRoot });
  const quorum = quorumStatus({
    root: workRoot,
    task: getTask(root, taskId),
    config,
    files: snapshot.files,
    diffHash: snapshot.diffHash,
  });
  if (quorum.required && !quorum.ok) {
    risk.status = 'AWAITING_HUMAN_APPROVAL';
    risk.reasons.push(`Approval quorum ${quorum.count}/${quorum.minApprovals}`);
  }
  recordChecks(root, taskId, { risk: risk.status });
  step(root, taskId, risk.status, { runId: run.runId, reasons: risk.reasons });
  return {
    status: risk.status,
    reasons: risk.reasons,
    report,
    profile: profile.name,
    exit: risk.status === 'COMMITTABLE' ? EXIT.OK : EXIT.HUMAN,
  };
}

function failing(report) {
  return report.gates.filter((g) => !['PASS', 'SKIP'].includes(g.status));
}
