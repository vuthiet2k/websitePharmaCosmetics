// Mission Control: chọn dự án, chuyển tab, tự làm mới (polling 3 giây) — local-first, không phụ thuộc ngoài.
import { get, h } from './api.js';
import { renderFleet } from './views/fleet.js';
import { renderDag } from './views/dag.js';
import { renderApprovals } from './views/approvals.js';
import { renderTelemetry } from './views/telemetry.js';

const VIEWS = { fleet: renderFleet, dag: renderDag, approvals: renderApprovals, telemetry: renderTelemetry };
const state = { view: 'fleet', project: null, session: null, busy: false };
const $view = document.getElementById('view');
const $select = document.getElementById('project');
const $live = document.getElementById('live');

async function refreshBadge() {
  if (!state.project) return;
  const { approvals } = await get(`/api/projects/${state.project}/approvals`);
  const badge = document.getElementById('approval-count');
  badge.textContent = String(approvals.length);
  badge.className = approvals.length ? 'badge' : 'badge zero';
}

async function render() {
  if (state.busy) return;
  state.busy = true;
  try {
    const node = await VIEWS[state.view]({ project: state.project, session: state.session, rerender: render });
    $view.replaceChildren(node);
    await refreshBadge();
    $live.className = 'live';
  } catch (err) {
    $view.replaceChildren(h('div', { class: 'empty' }, `Lỗi: ${err.message}`));
    $live.className = 'live off';
  } finally {
    state.busy = false;
  }
}

async function boot() {
  state.session = await get('/api/session');
  state.project = state.session.current ?? state.session.projects[0]?.projectId ?? null;
  $select.replaceChildren(
    ...state.session.projects.map((p) =>
      h('option', { value: p.projectId, selected: p.projectId === state.project }, p.slug),
    ),
  );
  $select.addEventListener('change', () => {
    state.project = $select.value;
    render();
  });
  document.getElementById('tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    state.view = btn.dataset.view;
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b === btn);
    render();
  });
  document.getElementById('foot').textContent = `brain spec ${state.session.brainVersion} · chỉ lắng nghe localhost`;
  await render();
  setInterval(() => {
    if (state.view !== 'approvals') render();
    else
      refreshBadge().then(
        () => ($live.className = 'live'),
        () => ($live.className = 'live off'),
      );
  }, 3000);
}

boot();
