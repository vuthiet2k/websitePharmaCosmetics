// Task publication binds the current worktree diff to signed evidence and explicitly distinguishes local/remote heads.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson, isInside } from '../util/fsx.mjs';
import { git } from '../verify/git.mjs';
import { getTask, mutateTask } from '../state.mjs';
import { approvalContext } from '../governance/context.mjs';
import { quorumStatus } from '../governance/quorum.mjs';
import { verifyEvidence } from '../evidence/attest.mjs';
import { evidenceCard, upsertCard } from './pr-card.mjs';
import { requiredReviewComments } from './review.mjs';

function stateFile(root, taskId) {
  if (!/^[\w.-]+$/.test(taskId)) throw new Error('Invalid forge task ID');
  return path.join(root, '.agent/state/forge', `${taskId}.json`);
}

function entriesOf(snapshot, priorFiles = []) {
  return [...new Set([...snapshot.files, ...priorFiles])].map((file) => {
    const full = path.resolve(snapshot.workRoot, file);
    if (!isInside(snapshot.workRoot, full)) throw new Error('Publication path outside worktree');
    if (!fs.existsSync(full)) return { path: file, deleted: true };
    if (!fs.lstatSync(full).isFile()) throw new Error('Publication requires regular files');
    const mode = git(snapshot.workRoot, ['ls-files', '-s', '--', file]).stdout.slice(0, 6);
    return { path: file, mode: mode === '100755' ? mode : '100644', content: fs.readFileSync(full).toString('base64') };
  });
}

export async function syncPullRequest({ root, taskId, forge, document, config, publish = false, open = false }) {
  const task = getTask(root, taskId);
  const snapshot = approvalContext(root, taskId);
  const verified = verifyEvidence(document, config.evidence?.publicKeys, {
    expectedDiffHash: snapshot.diffHash,
    requireEd25519: config.evidence?.requireSigning,
  });
  if (!verified.ok || verified.bundle.taskId !== taskId || verified.bundle.baseCommit !== snapshot.baseCommit)
    throw new Error('PR requires valid evidence for the exact current task diff and base');
  const file = stateFile(root, taskId);
  const state = readJson(file, null) ?? { head: `haness/${taskId}`, base: config.forge?.base ?? 'main', seen: [] };
  let remoteHead;
  if (publish) {
    const parent = state.publishedHead ?? (await forge.branchHead(state.base));
    if (!state.publishedHead && parent !== snapshot.baseCommit)
      throw new Error('Remote base changed; rebase and verify task evidence before publication');
    if (state.publishedHead && (await forge.branchHead(state.head)) !== state.publishedHead)
      throw new Error('Remote PR branch changed; reconcile before publication');
    remoteHead = await forge.publishCommit({
      branch: state.head,
      parent,
      entries: entriesOf(snapshot, state.files),
      message: `${taskId}: ${task.title}`,
      create: !state.publishedHead,
    });
    state.publishedHead = remoteHead;
    state.publishedDiffHash = snapshot.diffHash;
    state.files = snapshot.files;
    writeJson(file, state);
  } else remoteHead = await forge.branchHead(state.head);
  const published = state.publishedHead === remoteHead && state.publishedDiffHash === snapshot.diffHash;
  if (open && !state.number) {
    if (!published) throw new Error('Publish the task branch with --publish before opening a PR');
    const pr = await forge.openPull({
      title: `${taskId}: ${task.title}`,
      head: state.head,
      base: state.base,
      body: 'HANESS task evidence and reviewer signatures are tracked in the Evidence Card.',
      draft: true,
    });
    state.number = pr.number;
    state.url = pr.html_url;
    writeJson(file, state);
  }
  if (!state.number) throw new Error('PR has not been opened for this task');
  const quorum = quorumStatus({
    root: snapshot.workRoot,
    task,
    files: snapshot.files,
    diffHash: snapshot.diffHash,
    config,
  });
  const card = evidenceCard({ bundle: verified.bundle, verified, quorum, published });
  const comment = await upsertCard(forge, state.number, card, state.cardId);
  state.cardId = comment.id;
  writeJson(file, state);
  return { ...state, published, quorum, verified: { ok: verified.ok, algorithm: verified.algorithm } };
}

export async function collectReviewRework({ root, taskId, forge, config }) {
  const file = stateFile(root, taskId);
  const state = readJson(file);
  const comments = requiredReviewComments(await forge.reviewComments(state.number), state.seen);
  if (!comments.length) return { state, comments, changed: false };
  const rework = comments.map((c) => `${c.file}:${c.line ?? '?'} (${c.by}): ${c.body}`).join('\n');
  mutateTask(
    root,
    taskId,
    (task) => {
      if (!['COMMITTABLE', 'AWAITING_HUMAN_APPROVAL', 'BUILDING'].includes(task.status))
        throw new Error('Review rework requires an active task awaiting integration');
      return {
        to: 'BUILDING',
        evidence: { stage: 'github-review', comments: comments.map((c) => c.id) },
        patch: {
          rework,
          requiredRework: comments,
          approval: null,
          checks: {},
          approvals: (task.approvals ?? []).map((a) => ({ ...a, invalidatedAt: new Date().toISOString() })),
        },
      };
    },
    { config },
  );
  // Mark only after the state-machine transaction succeeds; retries never lose an unprocessed review.
  state.seen = [...new Set([...(state.seen ?? []), ...comments.map((c) => c.hash)])].slice(-1000);
  writeJson(file, state);
  return { state, comments, changed: true };
}
