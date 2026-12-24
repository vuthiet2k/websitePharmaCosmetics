// Máy trạng thái task (docs/03 §3, ADR-0008). Chỉ harness ghi status; mỗi chuyển ghi transitions.log.
import path from 'node:path';
import { readJson, writeJson, appendLine, exists, nowIso, hashFile, walkFiles } from './util/fsx.mjs';
import { withLock } from './util/mutex.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { autoRaiseRisk } from './risk-gate.mjs';
import { matchGlob } from './util/glob.mjs';

export const MAIN_STATES = [
  'NEW',
  'SPECIFYING',
  'WAITING_INPUT',
  'PLANNED',
  'RECONCILING',
  'BUILDING',
  'STATIC_GATE',
  'TESTING',
  'EVALUATING',
  'RISK_CHECK',
  'AWAITING_HUMAN_APPROVAL',
  'COMMITTABLE',
  'DONE',
];
export const SIDE_STATES = ['BLOCKED', 'ENVIRONMENT_BLOCKED', 'CANCELLED'];
export const LEGACY_ALIASES = { DISCOVERED: 'PLANNED' };
const PLAN_SOURCES = ['NEW', 'SPECIFYING', 'WAITING_INPUT'];

const EDGES = readJson(new URL('./state-transitions.json', import.meta.url));

export function normalizeStatus(status) {
  return LEGACY_ALIASES[status] ?? status;
}

export function canTransition(from, to) {
  const f = normalizeStatus(from);
  if (SIDE_STATES.includes(to)) return !['DONE', 'CANCELLED'].includes(f) && f !== to;
  return (EDGES[f] ?? []).includes(to);
}

export function loadFeatureList(root) {
  const file = projectPaths(root).featureList;
  const data = readJson(file, { schemaVersion: 1, tasks: [] });
  for (const t of data.tasks) t.status = normalizeStatus(t.status ?? 'NEW');
  return data;
}

export function featureListHashFile(root) {
  return path.join(projectPaths(root).state, 'feature_list.sha256');
}

// Nén task DONE đã có commit để tránh phình feature_list.json và tiết kiệm token ngữ cảnh.
export function compactDoneTask(task) {
  if (!task || normalizeStatus(task.status) !== 'DONE' || !task.commit) return task;
  return { id: task.id, title: task.title, status: 'DONE', commit: task.commit };
}

export function compactDoneTasks(root, taskIds = null) {
  const p = projectPaths(root);
  const filter = taskIds ? new Set(taskIds) : null;
  return withLock(`${p.featureList}.lock`, () => {
    const data = loadFeatureList(root);
    let compacted = 0;
    data.tasks = data.tasks.map((t) => {
      if (filter && !filter.has(t.id)) return t;
      const next = compactDoneTask(t);
      if (next !== t) compacted += 1;
      return next;
    });
    if (compacted) saveFeatureList(root, data);
    return { compacted, tasks: data.tasks };
  });
}

// Ghi kèm hash để tamper-check phát hiện sửa tay ngoài state.mjs.
export function saveFeatureList(root, data) {
  const p = projectPaths(root);
  writeJson(p.featureList, data);
  writeJson(featureListHashFile(root), { hash: hashFile(p.featureList) });
}

export function getTask(root, taskId) {
  const task = loadFeatureList(root).tasks.find((t) => t.id === taskId);
  if (!task) throw new HarnessError('TASK_UNKNOWN', `Không có task ${taskId}`);
  return task;
}

// Điều kiện NEW → PLANNED (docs/03 §3). Trả danh sách lỗi (rỗng = hợp lệ).
export function validateForPlanning(task, { root, tasks, config }) {
  const errors = [];
  if (!Array.isArray(task.acceptance) || task.acceptance.length < 1) errors.push('acceptance phải có ≥ 1 tiêu chí');
  if (!['normal', 'high'].includes(task.risk)) errors.push('risk phải là normal | high');
  errors.push(...validateScope(task, { root, config }));
  for (const dep of task.depends_on ?? []) {
    const d = tasks.find((t) => t.id === dep);
    if (!d) errors.push(`depends_on không tồn tại: ${dep}`);
    else if (['CANCELLED', 'BLOCKED'].includes(d.status)) errors.push(`depends_on ${dep} đang ${d.status}`);
  }
  return errors;
}

// Phần phạm vi của cổng lập kế hoạch (files_allowed/uses): dùng chung cho validateForPlanning và task rescope.
export function validateScope(task, { root, config }) {
  const errors = [];
  if (!Array.isArray(task.files_allowed) || task.files_allowed.length < 1)
    errors.push('files_allowed phải có ≥ 1 file');
  const uses = task.uses ?? [];
  if (!uses.length && !task.new_code_justification) errors.push('uses rỗng cần new_code_justification');
  const projectFiles = uses.some((u) => /[*?{[]/.test(u)) ? walkFiles(root) : [];
  for (const u of uses) {
    const present = exists(path.join(root, u)) || projectFiles.some((file) => matchGlob(file, u));
    if (!present) errors.push(`uses không tồn tại: ${u}`);
  }
  for (const f of [...uses, ...(task.files_allowed ?? [])]) {
    if (typeof f !== 'string' || !f.trim() || /[\s`"'<>|]/.test(f))
      errors.push(`đường dẫn không hợp lệ (chứa khoảng trắng/ký tự lạ): ${f}`);
    else if (path.isAbsolute(f) || f.includes('\\') || f.split('/').includes('..'))
      errors.push(`đường dẫn phải tương đối '/': ${f}`);
  }
  if (config?.budget && (task.files_allowed?.length ?? 0) > config.budget.maxChangedFiles) {
    errors.push(`files_allowed vượt budget.maxChangedFiles (${config.budget.maxChangedFiles})`);
  }
  return errors;
}

function guard(task, to, ctx) {
  if (to === 'PLANNED' && PLAN_SOURCES.includes(task.status)) {
    const errors = validateForPlanning(task, ctx);
    if (errors.length) throw new HarnessError('PLAN_INVALID', `${task.id}: ${errors.join('; ')}`, { details: errors });
    const raised = autoRaiseRisk(task, ctx.config ?? {});
    if (raised.raised) task.risk = 'high';
  }
  if (to === 'BUILDING' && task.status === 'PLANNED') {
    const pending = (task.depends_on ?? []).filter((d) => ctx.tasks.find((t) => t.id === d)?.status !== 'DONE');
    if (pending.length) throw new HarnessError('DEPENDENCY_PENDING', `${task.id} chờ ${pending.join(', ')}`);
  }
}

/**
 * Chuyển trạng thái. actor ∈ harness | human. Builder/Evaluator không bao giờ gọi trực tiếp (P2).
 * @returns {object} task sau khi chuyển
 */
export function transition(root, taskId, to, { evidence = null, actor = 'harness', config, patch } = {}) {
  if (typeof to !== 'string' || !to.length) throw new HarnessError('TRANSITION_INVALID', 'Missing target state');
  return mutateTask(root, taskId, () => ({ to, patch, evidence }), { actor, config });
}

// Atomic control-plane update; optional transitions retain the same edge and planning guards.
export function mutateTask(root, taskId, operation, { actor = 'harness', config } = {}) {
  if (actor !== 'harness' && actor !== 'human')
    throw new HarnessError('ROLE_FORBIDDEN', `Vai ${actor} không được ghi trạng thái`);
  const p = projectPaths(root);
  return withLock(`${p.featureList}.lock`, () => {
    const data = loadFeatureList(root);
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task) throw new HarnessError('TASK_UNKNOWN', `Không có task ${taskId}`);
    const { to, patch, evidence } = operation(structuredClone(task)) ?? {};
    const from = task.status;
    if (to !== undefined && !canTransition(from, to))
      throw new HarnessError('TRANSITION_INVALID', `${taskId}: ${from} → ${to} không hợp lệ`);
    const candidate = { ...task, ...patch, status: from };
    if (to) guard(candidate, to, { root, tasks: data.tasks, config });
    if (to === 'BUILDING' && evidence?.reconciled !== true) task.attempts = (task.attempts ?? 0) + 1;
    if (patch && Object.hasOwn(patch, 'id') && patch.id !== taskId)
      throw new HarnessError('TASK_ID_IMMUTABLE', 'Task identity cannot change');
    if (patch) Object.assign(task, patch);
    if (to) task.risk = candidate.risk;
    task.status = to ?? from;
    const at = nowIso();
    if (to) task.history = [...(task.history ?? []), { from, to, at, actor, ...(evidence ? { evidence } : {}) }];
    saveFeatureList(root, data);
    if (to)
      appendLine(p.transitions, [at, taskId, from, to, actor, evidence ? JSON.stringify(evidence) : ''].join(' | '));
    return task;
  });
}

export function addTasks(root, newTasks) {
  const p = projectPaths(root);
  return withLock(`${p.featureList}.lock`, () => {
    const data = loadFeatureList(root);
    for (const t of newTasks) {
      if (data.tasks.some((x) => x.id === t.id)) throw new HarnessError('TASK_DUPLICATE', `Trùng id ${t.id}`);
      data.tasks.push({ status: 'NEW', attempts: 0, history: [], risk: 'normal', depends_on: [], uses: [], ...t });
    }
    saveFeatureList(root, data);
    return data;
  });
}
