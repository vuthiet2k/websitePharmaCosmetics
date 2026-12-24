import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson, writeText, nowIso, newRunId, hashFile, sha256 } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { loadConfig } from './config.mjs';
import { getTask, loadFeatureList, mutateTask, transition, featureListHashFile } from './state.mjs';
import { sessionFiles } from './rules/session.mjs';
import { headCommit, git, diffPatch } from './verify/git.mjs';
import { selectProfile } from './profiles.mjs';

const FRESH_SESSION = ['discovery', 'reads', 'stopBlocks', 'verdict', 'brief'];
const STARTABLE = [
  'PLANNED',
  'RECONCILING',
  'BUILDING',
  'STATIC_GATE',
  'TESTING',
  'EVALUATING',
  'COMMITTABLE',
  'AWAITING_HUMAN_APPROVAL',
  'ENVIRONMENT_BLOCKED',
];

export function computeWorktreeDigest(workDir, baseCommit) {
  const head = headCommit(workDir) ?? '';
  const status = git(workDir, ['status', '--porcelain'], { allowFail: true }).stdout;
  const patch = baseCommit ? diffPatch(workDir, baseCommit) : '';
  const rawRun = readJson(projectPaths(workDir).runState, null);
  const run = rawRun ? (({ worktreeDigest: _d, ...rest }) => rest)(rawRun) : null;
  const dir = sessionFiles(workDir).dir;
  const vf = readJson(path.join(dir, 'verify-full.json'), null);
  const ev = readJson(path.join(dir, 'evaluator.json'), null);
  const verify = vf ? { status: vf.status, baseCommit: vf.baseCommit, changed: vf.changed } : null;
  const meta = { head, baseCommit: baseCommit ?? null, status, run, verify, evaluator: ev?.verdict ?? null };
  return sha256(`${JSON.stringify(meta)}\n${patch}`);
}

function builderBrief(task, run) {
  const { id, title, spec, description, acceptance, files_allowed, uses, risk, rework, requiredRework } = task;
  const scope = { id, title, spec, description, acceptance, files_allowed, uses, risk, rework, requiredRework };
  return [
    `# ${id} · ${run.runId} · lượt ${run.attempt}`,
    'Đọc mọi tệp trong uses sau khi chạy discover. Chỉ sửa tệp thuộc phạm vi được giao.',
    '',
    '~~~json',
    JSON.stringify(scope, null, 2),
    '~~~',
    '',
  ].join('\n');
}

// `stateHidden`: worktree vừa được createTaskWorktree/attachExistingBranch đánh skip-worktree (cờ nằm trong
// index, ghi tệp không xoá cờ) ⇒ bỏ lượt `update-index` lặp trước Builder.
function syncWorktreeFeatureList(root, workRoot, task, stateHidden) {
  const fl = projectPaths(workRoot).featureList;
  const src = loadFeatureList(root);
  const progress = '.agent/progress.txt';
  const tasks = (src.tasks ?? []).map((t) => {
    if (t.id !== task.id) return t;
    const allowed = [...new Set([...(task.files_allowed ?? []), progress])];
    return { ...task, files_allowed: allowed };
  });
  writeJson(fl, { schemaVersion: src.schemaVersion ?? 1, ...src, tasks });
  if (!stateHidden) git(workRoot, ['update-index', '--skip-worktree', '.agent/feature_list.json'], { allowFail: true });
  writeJson(featureListHashFile(workRoot), { hash: hashFile(fl) });
}

export function startTask(root, taskId, opts = {}) {
  const { config = loadConfig(root), runId = newRunId(), rework, workRoot = root, baseCommit, stateHidden } = opts;
  const before = getTask(root, taskId);
  if (!STARTABLE.includes(before.status))
    throw new HarnessError('TRANSITION_INVALID', `${taskId} đang ${before.status}`);
  let task = before;
  if (before.status !== 'BUILDING') {
    const patch = rework ? { rework } : undefined;
    task = transition(root, taskId, 'BUILDING', { config, evidence: { runId }, patch });
  } else if (rework) {
    task = mutateTask(root, taskId, () => ({ patch: { rework } }));
  }
  const files = sessionFiles(workRoot);
  for (const k of FRESH_SESSION) fs.rmSync(files[k], { force: true });
  const profile = selectProfile(task, config);
  const base = baseCommit ?? headCommit(workRoot);
  const autoDiscovery = Boolean(task.files_allowed?.length > 0);
  const run = {
    taskId,
    attempt: task.attempts,
    runId,
    baseCommit: base,
    profile: profile.name,
    autoDiscovery,
    startedAt: nowIso(),
  };
  if (workRoot !== root) {
    const { history: _h, ...snapshot } = task;
    Object.assign(run, { task: snapshot, stateRoot: 'main' });
    syncWorktreeFeatureList(root, workRoot, task, stateHidden);
  }
  if (autoDiscovery) {
    writeJson(files.discovery, { ok: true, taskId, uses: task.uses ?? [], missing: [], at: nowIso() });
  }
  writeJson(projectPaths(workRoot).runState, run);
  writeText(files.brief, builderBrief(task, run));
  run.worktreeDigest = computeWorktreeDigest(workRoot, base);
  writeJson(projectPaths(workRoot).runState, run);
  return { task, run, profile };
}
