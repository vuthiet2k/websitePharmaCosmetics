// Pipeline 1 task (docs/03 §3, ADR-0008): start (PLANNED→BUILDING + run-state) và
// finish (No-Op guard → cổng tĩnh → test → evaluator → risk). Mọi chuyển trạng thái đi qua state.mjs.
import fs from 'node:fs';
import { readJson, writeJson, nowIso } from './util/fsx.mjs';
import { HarnessError, EXIT } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { loadConfig } from './config.mjs';
import { getTask, transition } from './state.mjs';
import { sessionFiles } from './rules/session.mjs';
import { isGitRepo, changedFiles } from './verify/git.mjs';
import { verify } from './verify/index.mjs';
import { buildVerifyContext } from './verify/context.mjs';
import { evaluateRisk } from './risk-gate.mjs';
import { selectProfile } from './profiles.mjs';
import { recordChecks, checksFromVerify } from './committer.mjs';
import { errorSignature } from './error-classifier.mjs';
import { approvalContext } from './governance/context.mjs';
import { quorumStatus } from './governance/quorum.mjs';
import { filterDeliverableChanges } from './orchestrator/preflight.mjs';
import { criterionChecks, unmetCriteria } from './criterion-checks.mjs';

import { computeWorktreeDigest } from './pipeline-start.mjs';
export { computeWorktreeDigest, startTask } from './pipeline-start.mjs';

function readVerdict(root, taskId) {
  const file = sessionFiles(root).verdict;
  const v = readJson(file, null);
  return v && v.taskId === taskId ? { verdict: v, file } : null;
}

/** Evaluator có thể trả góp ý là chuỗi hoặc {file, problem, fix}; Builder luôn cần nội dung đọc được. */
function reworkText(item) {
  if (!item || typeof item !== 'object') return String(item ?? '');
  const detail = [item.problem, item.fix].filter(Boolean).join(' → ');
  if (!detail) return JSON.stringify(item);
  return item.file ? `${item.file}: ${detail}` : detail;
}

function step(root, taskId, to, evidence) {
  return transition(root, taskId, to, { evidence });
}

/** Chuyển tiến độ từng cổng của verify thành sự kiện `gate`; lỗi phát sự kiện không được làm hỏng lượt kiểm tra. */
export function gateEmitter(opts, taskId) {
  if (opts.onGate) return opts.onGate;
  if (typeof opts.emit !== 'function') return undefined;
  return (gate) => {
    try {
      opts.emit({ type: 'gate', taskId, ...gate });
    } catch {
      // Studio chỉ hiển thị tiến độ; bỏ qua để verify tiếp tục.
    }
  };
}

/** Không có tệp giao nộp nào đổi so với base (bỏ file harness tự ghi, state, ghi chú agent). */
function lacksDeliverables(task, run, workRoot, config) {
  if (task.allow_report_only || !isGitRepo(workRoot)) return false;
  return !filterDeliverableChanges(changedFiles(workRoot, run.baseCommit ?? 'HEAD'), config).length;
}

// Dùng cho cả lượt BUILDING lẫn lượt vào thẳng EVALUATING từ đối soát: không đổi code thì không được duyệt.
function rejectNoChanges(root, task, run, config) {
  const list = (task.files_allowed ?? []).join(', ') || '(chưa khai báo)';
  const rework = `[NO_CODE_CHANGES] Chưa có tệp code nào thay đổi. Hãy sửa trong files_allowed (${list}).`;
  const signature = `NO_CODE_CHANGES:${task.id}`;
  transition(root, task.id, 'BUILDING', {
    evidence: { runId: run.runId, verdict: 'NO_CODE_CHANGES' },
    patch: { rework },
    config,
  });
  return { status: 'NO_CODE_CHANGES', signature, detail: rework, exit: EXIT.FAIL };
}

async function staticAndTests(root, task, run, opts) {
  if (lacksDeliverables(task, run, opts.workRoot, opts.config)) return { ok: false, noCodeChanges: true };
  const report = await verify({
    root: opts.workRoot,
    mode: 'full',
    config: opts.config,
    env: opts.env ?? {},
    runId: run.runId,
    taskId: task.id,
    profile: selectProfile(task, opts.config).settings,
    onGate: gateEmitter(opts, task.id),
  });
  recordChecks(root, task.id, checksFromVerify(report));
  if (report.status !== 'PASS') return { report, ok: false };
  step(root, task.id, 'STATIC_GATE', { runId: run.runId });
  step(root, task.id, 'TESTING', { runId: run.runId });
  step(root, task.id, 'EVALUATING', { runId: run.runId });
  return { report, ok: true };
}

function stampRunDigest(workRoot, run) {
  const updated = { ...run, worktreeDigest: computeWorktreeDigest(workRoot, run.baseCommit) };
  writeJson(projectPaths(workRoot).runState, updated);
}

function recordGateFail(root, taskId, run, report) {
  const gates = failing(report).map((g) => g.name);
  if (report.status === 'ENVIRONMENT_BLOCKED') {
    step(root, taskId, 'ENVIRONMENT_BLOCKED', { runId: run.runId, gates });
    return { status: 'ENVIRONMENT_BLOCKED', report, exit: EXIT.ENV };
  }
  const signature = errorSignature(
    failing(report)
      .map((g) => `${g.name}\n${g.tail ?? g.details}`)
      .join('\n'),
  );
  const details = failing(report).map((g) => String(g.details ?? '').slice(0, 300));
  const rework = failing(report)
    .map((g) => `[${g.name}] ${g.details ?? ''}${g.tail ? `\n${String(g.tail).slice(0, 600)}` : ''}`)
    .join('\n\n')
    .slice(0, 2000);
  transition(root, taskId, 'BUILDING', {
    evidence: { runId: run.runId, verdict: 'FAIL', gates, details, signature },
    patch: rework ? { rework } : undefined,
  });
  return { status: 'FAIL', report, signature, exit: EXIT.FAIL };
}

/** Verify the attempt, record the evaluator verdict and apply the risk policy. */
export async function finishTask(root, taskId, opts = {}) {
  const config = opts.config ?? loadConfig(root);
  const workRoot = opts.workRoot ?? root;
  const run = readJson(projectPaths(workRoot).runState, null);
  let task = getTask(root, taskId);
  if (!run || run.taskId !== taskId) throw new HarnessError('NO_RUN', `${taskId} chưa start`);
  let report = null;
  try {
    if (task.status === 'BUILDING') {
      const r = await staticAndTests(root, task, run, { ...opts, config, workRoot });
      if (r.noCodeChanges) return rejectNoChanges(root, task, run, config);
      report = r.report;
      if (!r.ok) return recordGateFail(root, taskId, run, report);
      task = getTask(root, taskId);
    } else if (task.status === 'EVALUATING' && lacksDeliverables(task, run, workRoot, config)) {
      return rejectNoChanges(root, task, run, config);
    }
    if (task.status !== 'EVALUATING') throw new HarnessError('TRANSITION_INVALID', `${taskId} đang ${task.status}`);
    const profile = selectProfile(task, config);
    if (profile.settings.evaluator === false)
      recordChecks(root, taskId, { evaluator: 'SKIP', ...criterionChecks(task) });
    else {
      const got = readVerdict(workRoot, taskId);
      if (!got) return { status: 'EVALUATOR_PENDING', report, exit: EXIT.HUMAN, profile: profile.name };
      fs.rmSync(got.file, { force: true });
      const criteria = criterionChecks(task, got.verdict.criteria);
      recordChecks(root, taskId, { evaluator: got.verdict.verdict, ...criteria });
      if (got.verdict.verdict !== 'PASS') {
        const rework = (got.verdict.requiredRework ?? []).map(reworkText).join('; ') || 'Evaluator REJECT';
        const issues = (got.verdict.issues ?? []).slice(0, 10);
        transition(root, taskId, 'BUILDING', {
          evidence: { runId: run.runId, verdict: 'REJECT', issues },
          patch: { rework },
          config,
        });
        return { status: 'REJECTED', verdict: got.verdict, exit: EXIT.FAIL };
      }
    }
    step(root, taskId, 'RISK_CHECK', { runId: run.runId });
    const changed =
      report?.changed ?? buildVerifyContext({ root: workRoot, config, taskId }).builderChanged.map((c) => c.path);
    task = getTask(root, taskId);
    const risk = evaluateRisk(task, changed, config);
    const unmet = unmetCriteria(task);
    if (unmet.length) risk.reasons.push(`Xong, còn thiếu ${unmet.length} tiêu chí. Cần người dùng xem kết quả.`);
    const snap = approvalContext(root, taskId, { workRoot });
    const q = quorumStatus({
      root: workRoot,
      task,
      config,
      files: snap.files,
      diffHash: snap.diffHash,
    });
    if (q.required && !q.ok) {
      risk.status = 'AWAITING_HUMAN_APPROVAL';
      risk.reasons.push(`Approval quorum ${q.count}/${q.minApprovals}`);
    }
    recordChecks(root, taskId, { risk: risk.status });
    step(root, taskId, risk.status, { runId: run.runId, reasons: risk.reasons });
    const exit = risk.status === 'COMMITTABLE' ? EXIT.OK : EXIT.HUMAN;
    return { status: risk.status, reasons: risk.reasons, report, profile: profile.name, exit };
  } finally {
    stampRunDigest(workRoot, run);
  }
}

export function failing(report) {
  return (report?.gates ?? []).filter((g) => ['FAIL', 'ENV'].includes(g.status));
}
