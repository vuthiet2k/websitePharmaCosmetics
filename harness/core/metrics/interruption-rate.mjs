// Đo "tỷ lệ làm phiền" (Roadmap EC-1.5, mục tiêu ≤ 20%) từ lịch sử trạng thái task thay vì đếm tay.
//
// Định nghĩa (chốt):
// - Tập xét: N task gần nhất (mặc định 5) có trạng thái hiện tại thuộc DONE, CANCELLED, BLOCKED,
//   ENVIRONMENT_BLOCKED, AWAITING_HUMAN_APPROVAL; sắp theo mốc `at` mới nhất trong history (giảm dần).
//   Bỏ qua task chưa từng chạy (không có chuyển nào vào BUILDING) — kể cả task DONE đã bị nén mất history.
// - questionRate: tỷ lệ task có ít nhất một chuyển vào WAITING_INPUT ("Chờ làm rõ" — AI hỏi lại người),
//   tính trên toàn bộ history (câu hỏi làm rõ trước khi chạy vẫn là làm phiền).
// - humanTouchRate: tỷ lệ task cần người can thiệp: có câu hỏi làm rõ, HOẶC có bất kỳ chuyển nào do
//   actor 'human' kể từ lần vào BUILDING đầu tiên (duyệt tay, đặt lại, đóng tay, huỷ, chặn tay...).
//   Ngoại lệ: chuyển mang evidence.approval với approver 'ai-manager' (AI Manager tự duyệt, ghi dưới
//   actor 'human' do state.mjs chỉ nhận harness|human) không tính. Chuyển của actor 'ai-manager'/'harness'
//   không tính. Thao tác của người trước khi chạy (lập kế hoạch tay, huỷ khi còn NEW) không tính.
// - Tỷ lệ = số task bị tính / số task xét; null khi không có task nào. meetsTarget xét humanTouchRate.
import { loadFeatureList } from '../state.mjs';

export const INTERRUPTION_TARGET = 0.2;
const OUTCOME_STATES = new Set(['DONE', 'CANCELLED', 'BLOCKED', 'ENVIRONMENT_BLOCKED', 'AWAITING_HUMAN_APPROVAL']);
const QUESTION_STATE = 'WAITING_INPUT';
const AI_APPROVER = 'ai-manager';

function latestAt(history) {
  let latest = '';
  for (const h of history) if (typeof h.at === 'string' && h.at > latest) latest = h.at;
  return latest;
}

function humanKind(h) {
  if (h.evidence?.approval || h.from === 'AWAITING_HUMAN_APPROVAL') return 'human-approval';
  if (h.to === 'PLANNED' || h.to === 'NEW') return 'human-reset';
  if (h.to === 'DONE') return 'human-close';
  if (h.to === 'CANCELLED') return 'human-cancel';
  return 'human-other';
}

function isAiApproval(h) {
  return String(h.evidence?.approval?.approver ?? '').toLowerCase() === AI_APPROVER;
}

function reasonOf(kind, h) {
  const reason = { kind, from: h.from, to: h.to, at: h.at };
  if (h.note) reason.note = h.note;
  return reason;
}

/** Phân loại một task: null nếu không thuộc tập xét, ngược lại { id, status, at, question, humanTouch, reasons }. */
export function classifyTask(task) {
  const history = Array.isArray(task?.history) ? task.history : [];
  if (!OUTCOME_STATES.has(task?.status)) return null;
  const startIdx = history.findIndex((h) => h.to === 'BUILDING');
  if (startIdx < 0) return null;
  const reasons = [];
  history.forEach((h, i) => {
    if (h.to === QUESTION_STATE) reasons.push(reasonOf('question', h));
    else if (i >= startIdx && h.actor === 'human' && !isAiApproval(h)) reasons.push(reasonOf(humanKind(h), h));
  });
  const question = reasons.some((r) => r.kind === 'question');
  return { id: task.id, status: task.status, at: latestAt(history), question, humanTouch: reasons.length > 0, reasons };
}

function rate(count, total) {
  if (!total) return null;
  return Math.round((count / total) * 1000) / 1000;
}

/** Hàm thuần: tính questionRate/humanTouchRate trên `last` task gần nhất đã có kết cục. */
export function interruptionRate(tasks, { last = 5 } = {}) {
  const n = Math.max(1, Math.floor(Number(last)) || 5);
  const rows = (tasks ?? [])
    .map(classifyTask)
    .filter(Boolean)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, n);
  const questions = rows.filter((r) => r.question).length;
  const touches = rows.filter((r) => r.humanTouch).length;
  const humanTouchRate = rate(touches, rows.length);
  return {
    last: n,
    considered: rows.length,
    questionRate: rate(questions, rows.length),
    humanTouchRate,
    target: INTERRUPTION_TARGET,
    meetsTarget: humanTouchRate === null ? null : humanTouchRate <= INTERRUPTION_TARGET,
    tasks: rows,
  };
}

/** Bộ nạp mỏng: đọc .agent/feature_list.json của dự án rồi tính. */
export function interruptionRateFor(root, opts = {}) {
  return interruptionRate(loadFeatureList(root).tasks, opts);
}
