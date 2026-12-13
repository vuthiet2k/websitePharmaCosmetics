// approve (docs/05 §2.4, P11): chỉ người (HARNESS_ROLE=human) chuyển AWAITING_HUMAN_APPROVAL → COMMITTABLE.
import { HarnessError, EXIT } from './util/cli.mjs';
import { mutateTask } from './state.mjs';
import { nowIso } from './util/fsx.mjs';
import { loadConfig } from './config.mjs';
import { approvalContext } from './governance/context.mjs';
import { quorumStatus } from './governance/quorum.mjs';
import { identity } from './governance/codeowners.mjs';
import { makeApprovalRecord } from './governance/approval-record.mjs';
import { appendAudit } from './governance/audit.mjs';

export function approve(root, taskId, options = {}) {
  const { env = process.env, note, decision = 'approve', config = loadConfig(root) } = options;
  if ((env.HARNESS_ROLE ?? '') !== 'human') {
    throw new HarnessError('ROLE_FORBIDDEN', 'approve chỉ chạy với HARNESS_ROLE=human', { exit: EXIT.HUMAN });
  }
  if (!['approve', 'reject'].includes(decision)) throw new HarnessError('BAD_DECISION', 'approve | reject required');
  const snapshot = approvalContext(root, taskId, options);
  const record = makeApprovalRecord(taskId, snapshot.diffHash, config, { ...options, env, decision });
  let quorum;
  const updated = mutateTask(
    root,
    taskId,
    (task) => {
      const context = { root: snapshot.workRoot, files: snapshot.files, diffHash: snapshot.diffHash, config };
      const prior = quorumStatus({ ...context, task });
      if (task.status !== 'AWAITING_HUMAN_APPROVAL' && !(task.status === 'COMMITTABLE' && !prior.ok)) {
        throw new HarnessError('NOT_AWAITING', `${taskId} đang ${task.status}, không chờ duyệt`);
      }
      const approvals = (task.approvals ?? []).map((approval) => {
        if (approval.invalidatedAt || (decision === 'approve' && approval.diffHash === snapshot.diffHash))
          return approval;
        return { ...approval, invalidatedAt: nowIso() };
      });
      if (
        decision === 'approve' &&
        approvals.some(
          (a) => !a.invalidatedAt && a.decision === 'approve' && identity(a.approver) === identity(record.approver),
        )
      ) {
        throw new HarnessError('DUPLICATE_APPROVAL', 'A reviewer cannot approve the same diff twice');
      }
      approvals.push(record);
      quorum = quorumStatus({ ...context, task: { ...task, approvals } });
      if (config.governance?.requireImmutableAudit || config.audit?.enabled) {
        appendAudit(
          root,
          {
            type: 'approval-submitted',
            taskId,
            approval: record,
            count: quorum.count,
            minApprovals: quorum.minApprovals,
          },
          { env },
        );
      }
      let to;
      if (decision === 'reject') to = 'BUILDING';
      else if (quorum.ok && task.status === 'AWAITING_HUMAN_APPROVAL') to = 'COMMITTABLE';
      else if (!quorum.ok && task.status === 'COMMITTABLE') to = 'AWAITING_HUMAN_APPROVAL';
      return {
        to,
        evidence: { approval: record, quorum: `${quorum.count}/${quorum.minApprovals}` },
        patch: {
          approvals,
          approval: decision === 'approve' && quorum.ok ? record : null,
          checks: {
            ...(task.checks ?? {}),
            risk: quorum.ok && decision === 'approve' ? 'APPROVED' : 'AWAITING_HUMAN_APPROVAL',
          },
          ...(decision === 'reject' ? { rework: note ?? 'Người duyệt từ chối' } : {}),
        },
      };
    },
    { actor: 'human', config },
  );
  return { task: updated, approval: record, quorum };
}
