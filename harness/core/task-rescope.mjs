// task rescope (chỉ HARNESS_ROLE=human): người sửa phạm vi (files_allowed/uses) khi Planner AI viết sai,
// đi qua API trạng thái (mutateTask, actor human) để giữ hash toàn vẹn và lịch sử; không đổi trạng thái task.
import { HarnessError, EXIT } from './util/cli.mjs';
import { nowIso } from './util/fsx.mjs';
import { loadConfig } from './config.mjs';
import { getTask, mutateTask, validateScope } from './state.mjs';
import { autoRaiseRisk } from './risk-gate.mjs';
import { mergeCriteria } from './criteria-merge.mjs';

// Chỉ trạng thái chưa chạy hoặc đang dừng; DONE/CANCELLED và BUILDING..COMMITTABLE bị từ chối.
const RESCOPABLE = ['NEW', 'PLANNED', 'BLOCKED', 'ENVIRONMENT_BLOCKED'];

export function parseList(value) {
  if (value === undefined || value === null || value === true) return null;
  const list = (Array.isArray(value) ? value : [value]).flatMap((v) => String(v).split(','));
  return [...new Set(list.map((v) => v.trim()).filter(Boolean))];
}

function assertHuman(env) {
  if ((env.HARNESS_ROLE ?? '') !== 'human') {
    throw new HarnessError('ROLE_FORBIDDEN', 'task rescope chỉ chạy với HARNESS_ROLE=human', { exit: EXIT.HUMAN });
  }
}

function assertRescopable(task) {
  if (RESCOPABLE.includes(task.status)) return;
  throw new HarnessError(
    'TASK_NOT_RESCOPABLE',
    `${task.id} đang ${task.status}; chỉ đổi phạm vi khi task ở ${RESCOPABLE.join(', ')}`,
  );
}

function assertScope(root, config, task, scope, usesGiven) {
  const errors = validateScope({ ...task, ...scope }, { root, config });
  if (!errors.length) return;
  const hint = usesGiven ? '' : ' (uses cũ không hợp lệ với phạm vi mới: cần --uses)';
  throw new HarnessError('PLAN_INVALID', `${task.id}: ${errors.join('; ')}${hint}`, { details: errors });
}

/**
 * Thay files_allowed (và uses nếu có) của task; `compactCriteria` gộp các tiêu chí nghiệm thu trùng ý (bản sau
 * thắng). Ghi bằng chứng {rescoped, from, to, criteria, note} vào history.
 * @returns {{task:object, from:object, to:object, riskRaised:boolean, criteria:object|null}}
 */
export function rescopeTask(root, taskId, options = {}) {
  const { env = process.env, note = null, config = loadConfig(root) } = options;
  assertHuman(env);
  const files = parseList(options.files);
  const compact = options.compactCriteria === true;
  if (!taskId || (!files?.length && !compact)) {
    throw new HarnessError('USAGE', 'task rescope <id> --files a,b[,c] [--uses x,y] [--compact-criteria] [--note ..]');
  }
  const uses = parseList(options.uses);
  const current = getTask(root, taskId);
  assertRescopable(current);
  const from = { files_allowed: current.files_allowed ?? [], uses: current.uses ?? [] };
  const to = { files_allowed: files ?? from.files_allowed, uses: uses ?? from.uses };
  if (files?.length || uses) assertScope(root, config, current, to, uses !== null);
  const acceptance = compact ? mergeCriteria(current.acceptance ?? []) : null;
  const criteria = acceptance && { before: (current.acceptance ?? []).length, after: acceptance.length };
  let riskRaised = false;
  const task = mutateTask(
    root,
    taskId,
    (t) => {
      assertRescopable(t);
      const evidence = { rescoped: true, from, to, ...(criteria ? { criteria } : {}), note: note ?? null };
      const entry = { from: t.status, to: t.status, at: nowIso(), actor: 'human', event: 'rescope', evidence };
      const patch = { ...to, ...(acceptance ? { acceptance } : {}), history: [...(t.history ?? []), entry] };
      // Task đã qua cổng lập kế hoạch: phạm vi mới có thể chạm vùng nhạy cảm → chỉ nâng risk, không hạ.
      if (t.status !== 'NEW' && autoRaiseRisk({ ...t, ...to }, config ?? {}).raised) {
        riskRaised = true;
        patch.risk = 'high';
      }
      return { patch };
    },
    { actor: 'human', config },
  );
  return { task, from, to, riskRaised, criteria };
}
