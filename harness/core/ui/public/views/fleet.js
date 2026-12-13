// Tổng quan Fleet: KPI + bảng dự án (spec, drift, task, readiness).
import { get, h, pill, fmtTime } from '../api.js';

const kpi = (label, value) =>
  h('div', { class: 'card kpi' }, h('div', { class: 'v' }, value ?? '—'), h('div', { class: 'l' }, label));

function readiness(r) {
  if (!r) return '—';
  return h(
    'div',
    { class: 'bar' },
    h('div', { class: 'meter' }, h('i', { class: `w-${r.score}`, 'data-w': r.score })),
    `${r.score} ${r.grade}`,
  );
}

function drift(p) {
  if (!p.reachable) return h('span', { class: 'pill s-bad' }, 'không truy cập');
  if (p.drift.lockDrift) return h('span', { class: 'pill s-bad' }, `lock lệch ${p.drift.lockDrift}`);
  if (p.drift.major) return h('span', { class: 'pill s-bad' }, 'MAJOR cũ');
  if (p.drift.outdated) return h('span', { class: 'pill s-warn' }, 'cũ');
  return h('span', { class: 'pill s-ok' }, 'mới nhất');
}

function taskSummary(t) {
  if (!t) return '—';
  const parts = Object.entries(t.byStatus).map(([s, n]) => h('span', { class: `pill s-${s}` }, `${s} ${n}`));
  return h('div', { class: 'row' }, ...parts);
}

export async function renderFleet() {
  const f = await get('/api/fleet');
  const rows = f.projects.map((p) =>
    h(
      'tr',
      {},
      h('td', {}, h('strong', {}, p.slug ?? p.projectId), h('div', { class: 'muted mono' }, p.projectId)),
      h('td', {}, p.adapter ?? '—', p.packs?.length ? h('div', { class: 'muted' }, p.packs.join(', ')) : null),
      h('td', { class: 'mono' }, p.specVersion ?? '—'),
      h('td', {}, drift(p)),
      h('td', {}, taskSummary(p.tasks)),
      h('td', {}, readiness(p.readiness)),
      h('td', { class: 'muted' }, p.git ? `${p.git.branch}${p.git.clean ? '' : ' (bẩn)'}` : '—'),
      h('td', { class: 'muted' }, fmtTime(p.lastSeen)),
    ),
  );
  const table = h(
    'table',
    {},
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        ...['Dự án', 'Stack', 'Spec', 'Drift', 'Task', 'Readiness', 'Git', 'Lần cuối'].map((x) => h('th', {}, x)),
      ),
    ),
    h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 8, class: 'muted' }, 'Registry trống'))),
  );
  const grid = h(
    'div',
    { class: 'grid' },
    kpi('Dự án', f.total),
    kpi('Truy cập được', f.reachable),
    kpi('Spec cũ', f.outdated),
    kpi('Chờ duyệt', f.awaiting),
    kpi('Readiness TB', f.avgReadiness),
    kpi('Brain', f.brainVersion),
  );
  const node = h('section', {}, grid, table);
  for (const i of node.querySelectorAll('i[data-w]')) i.style.width = `${i.dataset.w}%`;
  return node;
}
