// Committer (docs/04): tiến trình Node, không phải LLM. Từ chối khi thiếu bất kỳ PASS nào.
import { readText, writeText, newRunId, exists } from './util/fsx.mjs';
import { HarnessError, EXIT } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { getTask, transition, loadFeatureList, saveFeatureList } from './state.mjs';
import { git, headCommit } from './verify/git.mjs';
import { withLock } from './util/mutex.mjs';
import { enforceQuorum } from './governance/revalidate.mjs';
import { loadConfig } from './config.mjs';
import { attestCommit } from './evidence/commit.mjs';
import { parseProgress } from './progress-format.mjs';
import { archiveContext, compact } from './archiver.mjs';
import { locateVaultDir } from './memory/store.mjs';

export const REQUIRED_CHECKS = ['tamper', 'scope', 'content', 'lint', 'typecheck', 'test', 'evaluator', 'risk'];
const OK = new Set(['PASS', 'SKIP', 'COMMITTABLE', 'APPROVED']);

// Gộp kết quả verify/evaluator/risk vào task.checks (ghi bởi harness qua state.mjs).
export function recordChecks(root, taskId, entries) {
  const p = projectPaths(root);
  return withLock(`${p.featureList}.lock`, () => {
    const data = loadFeatureList(root);
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task) throw new HarnessError('TASK_UNKNOWN', `Không có task ${taskId}`);
    task.checks = { ...(task.checks ?? {}), ...entries };
    saveFeatureList(root, data);
    return task.checks;
  });
}

export function checksFromVerify(report) {
  return Object.fromEntries(report.gates.map((g) => [g.name, g.status]));
}

export function missingChecks(task, required = REQUIRED_CHECKS, config = {}) {
  const checks = task.checks ?? {};
  const disabled = new Set(config?.gates?.disabled ?? []);
  const base = required.filter((g) => g === 'tamper' || !disabled.has(g));
  const configured = (config?.gates?.enabled ?? []).filter((name) => name === 'tamper' || !disabled.has(name));
  const softScope =
    config?.discipline?.bootstrapInWorktree === true || config?.verify?.softScopeOutsideAllowed === true;
  const missing = [...new Set([...base, ...configured])].filter((c) => {
    if (c === 'scope' && checks[c] === 'WARN' && softScope) return false;
    return !OK.has(checks[c]);
  });
  if (task.risk === 'high' || checks.risk === 'AWAITING_HUMAN_APPROVAL') {
    if (!task.approval || task.approval.decision !== 'approve') missing.push('approval');
  }
  return missing;
}

export function commitMessage(task, { runId, trailers = {} }) {
  const lines = [`${task.id}: ${task.title}`, '', `Harness-Run: ${runId}`];
  for (const [k, v] of Object.entries(trailers)) lines.push(`${k}: ${v}`);
  return `${lines.join('\n')}\n`;
}

// Dùng danh tính git của repo; chỉ khi chưa cấu hình mới dùng danh tính Committer mặc định.
export function identityArgs(root) {
  const name = git(root, ['config', 'user.name'], { allowFail: true }).stdout.trim();
  const email = git(root, ['config', 'user.email'], { allowFail: true }).stdout.trim();
  const args = [];
  if (!name) args.push('-c', 'user.name=HANESS Committer');
  if (!email) args.push('-c', 'user.email=committer@haness.local');
  return args;
}

function maybeCompactProgress(stateRoot, config, env) {
  try {
    const p = projectPaths(stateRoot);
    if (!exists(p.progress) || !exists(p.project)) return;
    const keep = config?.orchestrator?.progressKeep ?? 5;
    if (parseProgress(readText(p.progress, '')).entries.length <= keep) return;
    compact(archiveContext(stateRoot, { vaultDir: locateVaultDir(stateRoot, env), config }));
  } catch {
    /* non-fatal: compaction failure must not leave task stuck in DONE without a git commit */
  }
}

/**
 * @param {string} root thư mục làm việc (checkout hoặc worktree) chứa thay đổi của task
 * @param {string} taskId
 * @param {{runId?:string, trailers?:object, env?:object, stateRoot?:string, required?:string[]}} opts
 */
export function commitTask(root, taskId, opts = {}) {
  const env = opts.env ?? process.env;
  if ((env.HARNESS_ROLE ?? 'harness') === 'builder') {
    throw new HarnessError('ROLE_FORBIDDEN', 'Builder không được commit (P2)', { exit: EXIT.BLOCK });
  }
  const stateRoot = opts.stateRoot ?? root;
  const config = loadConfig(stateRoot);
  const task = getTask(stateRoot, taskId);
  if (task.status !== 'COMMITTABLE') throw new HarnessError('NOT_COMMITTABLE', `${taskId} đang ${task.status}`);
  const quorum = enforceQuorum(stateRoot, taskId, { workRoot: root, env });
  if (!quorum.ok) throw new HarnessError('APPROVAL_QUORUM', 'Current diff needs renewed approval quorum');
  const missing = missingChecks(task, opts.required, config);
  if (missing.length)
    throw new HarnessError('CHECKS_MISSING', `${taskId} thiếu PASS: ${missing.join(', ')}`, { details: missing });
  const runId = opts.runId ?? newRunId();
  const evidence = attestCommit({ root, stateRoot, task, config, env, runId });
  maybeCompactProgress(stateRoot, config, env);
  const featureFile = projectPaths(stateRoot).featureList;
  const snapshot = readText(featureFile);
  const updated = transition(stateRoot, taskId, 'DONE', { evidence: { runId } });
  try {
    git(root, ['add', '-A']);
    const msg = commitMessage(updated, { runId, trailers: { ...opts.trailers, ...evidence?.trailers } });
    git(root, [...identityArgs(root), 'commit', '-q', '-F', '-'], { input: msg });
  } catch (err) {
    writeText(featureFile, snapshot);
    const data = loadFeatureList(stateRoot);
    saveFeatureList(stateRoot, data);
    throw new HarnessError('COMMIT_FAILED', `git commit thất bại: ${err.message}`);
  }
  return { taskId, runId, commit: headCommit(root) };
}
