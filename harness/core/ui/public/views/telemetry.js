// Telemetry & Cost Dashboard + đề xuất của Failure Miner.
import { get, h, pill, fmtTime } from '../api.js';
import { healingCards } from './healing.js';

function statsTable(title, stats) {
  const rows = Object.entries(stats.groups).map(([k, g]) =>
    h(
      'tr',
      {},
      h('td', {}, h('strong', {}, k)),
      h('td', {}, String(g.runs)),
      h(
        'td',
        {},
        h(
          'div',
          { class: 'bar' },
          h('div', { class: 'meter' }, h('i', { 'data-w': Math.round(g.successRate * 100) })),
          `${Math.round(g.successRate * 100)}%`,
        ),
      ),
      h('td', {}, `${Math.round(g.passFirstTryRate * 100)}%`),
      h('td', {}, String(g.avgAttempts)),
      h('td', { class: 'mono' }, `$${g.totalCost}`),
      h('td', {}, `${(g.avgDurationMs / 1000).toFixed(1)}s`),
    ),
  );
  return h(
    'div',
    { class: 'card' },
    h('h3', {}, title),
    h(
      'table',
      {},
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ...['Nhóm', 'Lần', 'Thành công', 'Pass lần 1', 'Attempt TB', 'Chi phí', 'Thời gian TB'].map((x) =>
            h('th', {}, x),
          ),
        ),
      ),
      h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 7, class: 'muted' }, 'Chưa có telemetry'))),
    ),
  );
}

function proposalCard(p) {
  const items = p.proposals.map((x) =>
    h(
      'li',
      {},
      h('strong', {}, `${x.id} `),
      x.type === 'bannedPattern'
        ? h('span', {}, 'Cấm mẫu ', h('code', { class: 'mono' }, x.support.sample), ` (${x.support.tasks.length} task)`)
        : h('span', {}, x.item ?? `${x.rule?.language}/${x.rule?.nodeType}`),
      x.counterfactual
        ? h(
            'div',
            { class: 'muted' },
            `FPR ${x.counterfactual.falsePositiveRate}; catch ${x.counterfactual.catchRate}; ` +
              `${x.counterfactual.cleanCommits} clean commits / ${x.counterfactual.failedDiffs} failed diffs`,
          )
        : null,
    ),
  );
  return h(
    'div',
    { class: 'card' },
    h('h3', {}, `${p.id} `, h('span', { class: 'muted' }, fmtTime(p.createdAt))),
    h(
      'div',
      { class: 'muted' },
      `${p.sources.failures} lỗi · ${p.sources.failedDiffs} diff thất bại · ${p.clusters.length} cụm`,
    ),
    h('ul', {}, ...items),
    p.adrDraft ? h('div', { class: 'muted mono' }, `Bản nháp ADR: .agent/state/${p.adrDraft}`) : null,
  );
}

export async function renderTelemetry({ project }) {
  if (!project) return h('div', { class: 'empty' }, 'Chọn dự án');
  const [t, { proposals }] = await Promise.all([
    get(`/api/projects/${project}/telemetry`),
    get(`/api/projects/${project}/proposals`),
  ]);
  const recent = h(
    'table',
    {},
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        ...['Lúc', 'Task', 'Provider', 'Loại', 'Kết quả', 'Attempt', 'Chi phí', 'Mã lỗi'].map((x) => h('th', {}, x)),
      ),
    ),
    h(
      'tbody',
      {},
      ...t.rows
        .slice()
        .reverse()
        .map((r) =>
          h(
            'tr',
            {},
            h('td', { class: 'muted' }, fmtTime(r.at)),
            h('td', {}, r.taskId),
            h('td', {}, `${r.provider ?? '—'} ${r.model ?? ''}`),
            h('td', {}, `${r.taskType}/${r.risk}`),
            h('td', {}, pill(r.outcome)),
            h('td', {}, String(r.attempts)),
            h('td', { class: 'mono' }, `$${r.costEstimate}`),
            h('td', { class: 'mono muted' }, r.errorCodes.join(', ') || '—'),
          ),
        ),
    ),
  );
  const node = h(
    'section',
    {},
    h(
      'div',
      { class: 'grid' },
      h(
        'div',
        { class: 'card kpi' },
        h('div', { class: 'v' }, `$${t.totalCost}`),
        h('div', { class: 'l' }, 'Tổng chi phí ước tính'),
      ),
      h(
        'div',
        { class: 'card kpi' },
        h('div', { class: 'v' }, String(t.byProvider.total)),
        h('div', { class: 'l' }, 'Lần chạy task'),
      ),
    ),
    h('div', { class: 'split' }, statsTable('Theo provider', t.byProvider), statsTable('Theo loại task', t.byTaskType)),
    h('h3', {}, 'Lần chạy gần đây'),
    recent,
    h('h3', {}, 'Đề xuất từ Failure Miner'),
    ...(proposals.length
      ? proposals.map(proposalCard)
      : [h('div', { class: 'empty' }, 'Chưa có — chạy `haness learn`')]),
  );
  node.append(await healingCards(project));
  for (const i of node.querySelectorAll('i[data-w]')) i.style.width = `${i.dataset.w}%`;
  return node;
}
