// Live DAG (SVG xếp tầng theo phụ thuộc) + Run Timeline (sự kiện run-log + chuyển trạng thái).
import { get, h, pill, fmtTime } from '../api.js';

const W = 250;
const HGT = 54;
const GAPX = 70;
const GAPY = 22;

function layout(tasks) {
  const cols = new Map();
  for (const t of tasks) cols.set(t.level, [...(cols.get(t.level) ?? []), t]);
  const pos = {};
  for (const [lvl, list] of cols)
    list.forEach((t, i) => (pos[t.id] = { x: 20 + lvl * (W + GAPX), y: 20 + i * (HGT + GAPY) }));
  const width = 40 + Math.max(...[...cols.keys()].map((l) => (l + 1) * (W + GAPX)), W);
  const height = 40 + Math.max(...[...cols.values()].map((l) => l.length)) * (HGT + GAPY);
  return { pos, width, height };
}

function dagSvg(dag) {
  if (!dag.tasks.length) return h('div', { class: 'empty' }, 'Chưa có task trong feature_list.json');
  const { pos, width, height } = layout(dag.tasks);
  const defs = h(
    'defs',
    {},
    h(
      'marker',
      { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' },
      h('path', { d: 'M0,0 L10,5 L0,10 z' }),
    ),
  );
  const edges = dag.edges.map((e) => {
    const a = pos[e.from];
    const b = pos[e.to];
    if (!a || !b) return null;
    const [x1, y1, x2, y2] = [a.x + W, a.y + HGT / 2, b.x, b.y + HGT / 2];
    const mx = (x1 + x2) / 2;
    return h('path', { d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}` });
  });
  const nodes = dag.tasks.map((t) => {
    const p = pos[t.id];
    return h(
      'g',
      { class: `s-${t.status}` },
      h('title', {}, `${t.id} · ${t.title}\n${t.status} · ${t.profile} · attempt ${t.attempts}`),
      h('rect', { x: p.x, y: p.y, width: W, height: HGT }),
      h('text', { x: p.x + 10, y: p.y + 20 }, `${t.id} ${t.risk === 'high' ? '⚠' : ''}`),
      h('text', { x: p.x + 10, y: p.y + 40, class: 'sub' }, `${t.status} · ${t.profile}`),
    );
  });
  return h('svg', { class: 'dag', viewBox: `0 0 ${width} ${height}`, height }, defs, ...edges, ...nodes);
}

function describe(e) {
  const bits = [e.type, e.taskId, e.status, e.role, e.provider, e.reason ?? e.detail].filter(Boolean);
  if (e.type === 'arena') bits.push(`winner ${e.winner}`);
  if (e.type === 'route') bits.push(`→ ${e.provider}`);
  return bits.join(' · ');
}

function timeline(tl) {
  const items = [
    ...tl.events.map((e) => ({ at: e.at, text: describe(e), cls: e.status ?? e.type })),
    ...tl.transitions.map((t) => ({ at: t.at, text: `${t.taskId}: ${t.from} → ${t.to} (${t.actor})`, cls: t.to })),
  ]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, 150);
  if (!items.length) return h('div', { class: 'empty' }, 'Chưa có lần chạy nào (`haness run`)');
  return h(
    'ul',
    { class: 'timeline' },
    ...items.map((i) => h('li', { class: `s-${i.cls}` }, h('time', {}, fmtTime(i.at)), i.text)),
  );
}

export async function renderDag({ project }) {
  if (!project) return h('div', { class: 'empty' }, 'Chọn dự án');
  const [dag, tl] = await Promise.all([get(`/api/projects/${project}/dag`), get(`/api/projects/${project}/timeline`)]);
  const table = h(
    'table',
    {},
    h(
      'thead',
      {},
      h('tr', {}, ...['Task', 'Trạng thái', 'Profile', 'Attempt', 'Phụ thuộc', 'Evidence'].map((x) => h('th', {}, x))),
    ),
    h(
      'tbody',
      {},
      ...dag.tasks.map((t) =>
        h(
          'tr',
          {},
          h('td', {}, h('strong', {}, t.id), ' ', t.title),
          h('td', {}, pill(t.status)),
          h('td', {}, t.profile),
          h('td', {}, String(t.attempts)),
          h('td', { class: 'mono' }, t.depends_on.join(', ') || '—'),
          h('td', { class: 'mono muted' }, t.evidence ? t.evidence.slice(0, 19) : '—'),
        ),
      ),
    ),
  );
  return h(
    'section',
    { class: 'split' },
    h('div', {}, h('h3', {}, 'DAG'), dagSvg(dag), h('h3', {}, 'Task'), table),
    h('div', { class: 'card' }, h('h3', {}, 'Run timeline'), timeline(tl)),
  );
}
