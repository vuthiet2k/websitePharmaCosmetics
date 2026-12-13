// Merge queue (ADR-0006 §3, §5): commit code của task trên nhánh agent/<id> (loại stateFiles), cherry-pick vào
// nhánh tích hợp theo thứ tự DAG, chạy lại cổng lệnh trên kết quả; xung đột/đỏ → rollback sạch về đỉnh trước.
// Progress của Builder đi kênh riêng: trích entry mới, đánh số lại, append vào checkout chính + commit trạng thái.
import { git, headCommit, fileAtBase } from '../verify/git.mjs';
import { readText, writeText } from '../util/fsx.mjs';
import { HarnessError } from '../util/cli.mjs';
import { projectPaths } from '../paths.mjs';
import { loadConfig } from '../config.mjs';
import { verify } from '../verify/index.mjs';
import { commitMessage, identityArgs } from '../committer.mjs';
import { parseProgress, appendEntry } from '../progress-format.mjs';

const MERGE_GATES = ['lint', 'typecheck', 'test'];

const exclude = (files) => files.map((f) => `:(exclude)${f}`);

/** Commit thay đổi code của task trên nhánh của worktree (không gồm stateFiles). */
export function commitTaskBranch(workDir, task, { stateFiles, runId, trailers = {} }) {
  // Data plane không được đổi control plane: loại stateFiles và toàn bộ .agent/state/ (ADR-0006 §3).
  git(workDir, ['add', '-A', '--', '.', ...exclude([...stateFiles, '.agent/state'])]);
  const staged = git(workDir, ['diff', '--cached', '--name-only']).stdout.trim();
  if (!staged) throw new HarnessError('NOTHING_TO_COMMIT', `${task.id}: không có thay đổi code để commit`);
  const msg = commitMessage(task, { runId, trailers });
  git(workDir, [...identityArgs(workDir), 'commit', '-q', '-F', '-'], { input: msg });
  return { commit: headCommit(workDir), files: staged.split('\n') };
}

/** Entry progress Builder thêm trong worktree so với baseCommit. */
export function newProgressEntries(workDir, baseCommit) {
  const now = parseProgress(readText(projectPaths(workDir).progress, ''));
  const before = parseProgress(fileAtBase(workDir, baseCommit, '.agent/progress.txt') ?? '');
  const known = new Set(before.entries.map((e) => e.header));
  return now.entries.filter((e) => !known.has(e.header));
}

const field = (e, name) => (e.body.find((l) => l.startsWith(`${name}:`)) ?? '').slice(name.length + 1).trim();

/** Append entry (đánh số S- lại theo checkout chính) và commit trạng thái `<id>: state`. */
export function syncState(root, taskId, entries, { stateFiles, extra = [] } = {}) {
  const p = projectPaths(root);
  let text = readText(p.progress, '');
  for (const e of entries) {
    const files = field(e, 'Files');
    text = appendEntry(text, {
      task: e.task,
      status: e.status,
      at: e.at,
      summary: e.summary,
      files: files ? files.split(/,\s*/) : [],
      gotchas: field(e, 'Gotchas') || '(không)',
      next: field(e, 'Next'),
    }).text;
  }
  for (const line of extra) text = appendEntry(text, line).text;
  writeText(p.progress, text);
  const dirty = git(root, ['status', '--porcelain', '--', ...stateFiles]).stdout.trim();
  if (!dirty) return { committed: false };
  git(root, [...identityArgs(root), 'commit', '-q', '-m', `${taskId}: state`, '--', ...stateFiles]);
  return { committed: true, commit: headCommit(root) };
}

/**
 * Cherry-pick commit của task vào worktree tích hợp rồi chạy lại cổng lệnh.
 * @returns {Promise<{status:'MERGED'|'CONFLICT'|'RED', head:string, report?:object, detail?:string}>}
 */
export async function mergeIntoIntegration(integrationDir, commit, { env = {}, runId, from } = {}) {
  const prev = headCommit(integrationDir);
  // from = điểm rẽ nhánh: nhập cả chuỗi commit của task (vd golden test của Spec-Test + code).
  const range = from && from !== commit ? `${from}..${commit}` : commit;
  const pick = git(integrationDir, [...identityArgs(integrationDir), 'cherry-pick', range], { allowFail: true });
  if (pick.code !== 0) {
    git(integrationDir, ['cherry-pick', '--abort'], { allowFail: true });
    git(integrationDir, ['reset', '--hard', prev], { allowFail: true });
    return { status: 'CONFLICT', head: headCommit(integrationDir), detail: `${pick.stdout}\n${pick.stderr}`.trim() };
  }
  const report = await verify({
    root: integrationDir,
    mode: 'full',
    config: loadConfig(integrationDir),
    env,
    runId,
    only: MERGE_GATES,
  });
  if (report.status !== 'PASS') {
    git(integrationDir, ['reset', '--hard', prev]);
    git(integrationDir, ['clean', '-fdq', '-e', '.agent/'], { allowFail: true });
    return { status: report.status === 'ENVIRONMENT_BLOCKED' ? 'ENV' : 'RED', head: prev, report };
  }
  return { status: 'MERGED', head: headCommit(integrationDir), report };
}

/** Hàng đợi tuần tự: mỗi lần nhập chờ lần trước xong (thứ tự = thứ tự gọi, orchestrator gọi theo DAG). */
export function createMergeQueue() {
  let tail = Promise.resolve();
  return {
    enqueue(fn) {
      const run = tail.then(fn, fn);
      tail = run.catch(() => undefined);
      return run;
    },
  };
}
