// Commit admission checks live source bytes again; stale approvals return to the inbox before any git commit.
import { loadConfig } from '../config.mjs';
import { getTask, mutateTask } from '../state.mjs';
import { nowIso } from '../util/fsx.mjs';
import { approvalContext } from './context.mjs';
import { quorumStatus } from './quorum.mjs';
import { appendAudit } from './audit.mjs';

export function reviewStatus(root, taskId, options = {}) {
  const config = options.config ?? loadConfig(root);
  const task = getTask(root, taskId);
  const snapshot = approvalContext(root, taskId, options);
  const status = quorumStatus({
    root: snapshot.workRoot,
    task,
    config,
    files: snapshot.files,
    diffHash: snapshot.diffHash,
  });
  return { ...status, baseCommit: snapshot.baseCommit };
}

export function enforceQuorum(root, taskId, options = {}) {
  const config = options.config ?? loadConfig(root);
  const snapshot = approvalContext(root, taskId, options);
  let status;
  const task = mutateTask(
    root,
    taskId,
    (current) => {
      status = quorumStatus({
        root: snapshot.workRoot,
        task: current,
        config,
        files: snapshot.files,
        diffHash: snapshot.diffHash,
      });
      if (status.ok) return {};
      if (config.governance?.requireImmutableAudit || config.audit?.enabled) {
        appendAudit(
          root,
          {
            type: 'approval-invalidated',
            taskId,
            diffHash: snapshot.diffHash,
            count: status.count,
            required: status.minApprovals,
          },
          { env: options.env ?? process.env },
        );
      }
      const approvals = (current.approvals ?? []).map((approval) =>
        approval.diffHash === snapshot.diffHash || approval.invalidatedAt
          ? approval
          : { ...approval, invalidatedAt: nowIso() },
      );
      return {
        to: current.status === 'COMMITTABLE' ? 'AWAITING_HUMAN_APPROVAL' : undefined,
        evidence: { reason: 'Approval quorum stale or incomplete', diffHash: snapshot.diffHash },
        patch: { approvals, approval: null, checks: { ...(current.checks ?? {}), risk: 'AWAITING_HUMAN_APPROVAL' } },
      };
    },
    { actor: 'harness', config },
  );
  return { ...status, task };
}
