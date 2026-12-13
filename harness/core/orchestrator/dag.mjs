// DAG task (ADR-0006): kiểm phụ thuộc (vòng, id lạ), thứ tự topo, xung đột files_allowed, chọn lô chạy song song.
import { HarnessError } from '../util/cli.mjs';
import { globToRegExp } from '../util/glob.mjs';
import { normalizeStatus } from '../state.mjs';

/** @returns {{order:string[], errors:string[]}} */
export function validateDag(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const errors = [];
  for (const t of tasks) {
    for (const d of t.depends_on ?? []) if (!byId.has(d)) errors.push(`${t.id} phụ thuộc task không tồn tại: ${d}`);
  }
  const order = [];
  const mark = new Map();
  const visit = (id, stack) => {
    if (mark.get(id) === 2) return;
    if (mark.get(id) === 1) {
      errors.push(`vòng phụ thuộc: ${[...stack, id].join(' → ')}`);
      return;
    }
    mark.set(id, 1);
    for (const d of byId.get(id)?.depends_on ?? []) if (byId.has(d)) visit(d, [...stack, id]);
    mark.set(id, 2);
    order.push(id);
  };
  for (const t of [...tasks].sort((a, b) => a.id.localeCompare(b.id))) visit(t.id, []);
  return { order, errors };
}

export function assertDag(tasks) {
  const r = validateDag(tasks);
  if (r.errors.length) throw new HarnessError('DAG_INVALID', r.errors.join('; '), { details: r.errors });
  return r.order;
}

const isGlob = (p) => /[*?]/.test(p);

/** Hai mẫu files_allowed có thể chạm cùng file? (đường dẫn trùng, glob khớp đường dẫn, hai glob cùng tiền tố). */
export function patternsOverlap(a, b) {
  if (a === b) return true;
  if (!isGlob(a) && !isGlob(b)) return false;
  if (isGlob(a) && !isGlob(b)) return globToRegExp(a).test(b);
  if (!isGlob(a) && isGlob(b)) return globToRegExp(b).test(a);
  const stem = (p) => p.slice(0, p.search(/[*?]/));
  const [x, y] = [stem(a), stem(b)];
  return x.startsWith(y) || y.startsWith(x);
}

export function conflicts(t1, t2) {
  return (t1.files_allowed ?? []).some((a) => (t2.files_allowed ?? []).some((b) => patternsOverlap(a, b)));
}

/**
 * Task sẵn sàng chạy: PLANNED, mọi phụ thuộc DONE, không xung đột file với task đang chạy/đã chọn.
 * @param {object[]} tasks toàn bộ task
 * @param {string[]} running id đang chạy
 * @param {number} slots số chỗ trống
 */
export function pickBatch(tasks, running, slots) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const order = assertDag(tasks);
  const busy = running.map((id) => byId.get(id)).filter(Boolean);
  const picked = [];
  for (const id of order) {
    if (picked.length >= slots) break;
    const t = byId.get(id);
    if (normalizeStatus(t.status) !== 'PLANNED' || running.includes(id)) continue;
    if (!(t.depends_on ?? []).every((d) => byId.get(d)?.status === 'DONE')) continue;
    if ([...busy, ...picked].some((o) => conflicts(o, t))) continue;
    picked.push(t);
  }
  return picked;
}

/** Task không bao giờ chạy được vì phụ thuộc (bắc cầu) BLOCKED/CANCELLED. */
export function starvedBy(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const dead = new Set(tasks.filter((t) => ['BLOCKED', 'CANCELLED'].includes(t.status)).map((t) => t.id));
  const out = {};
  const deadDep = (t, seen = new Set()) => {
    for (const d of t.depends_on ?? []) {
      if (dead.has(d)) return d;
      if (seen.has(d) || !byId.has(d)) continue;
      seen.add(d);
      const hit = deadDep(byId.get(d), seen);
      if (hit) return hit;
    }
    return null;
  };
  for (const t of tasks) {
    if (normalizeStatus(t.status) !== 'PLANNED') continue;
    const hit = deadDep(t);
    if (hit) out[t.id] = hit;
  }
  return out;
}
