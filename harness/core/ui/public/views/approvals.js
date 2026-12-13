// Approval Inbox: task AWAITING_HUMAN_APPROVAL — lý do rủi ro, diff, cổng, Evaluator, Arena.
// Approve/Reject gọi API thật (token CSRF trong header).
import { get, post, h, pill } from '../api.js';
import { signApproval } from '../signing.js';

function diffView(text) {
  if (!text) return h('div', { class: 'muted' }, 'Không có diff (worktree đã dọn?)');
  const lines = text.split('\n').map((l) => {
    let cls = '';
    if (l.startsWith('+') && !l.startsWith('+++')) cls = 'add';
    else if (l.startsWith('-') && !l.startsWith('---')) cls = 'del';
    else if (l.startsWith('@@')) cls = 'hunk';
    return h('div', { class: cls }, l || ' ');
  });
  return h('pre', { class: 'diff' }, ...lines);
}

function card(a, project, rerender) {
  const field = (placeholder) => h('input', { type: 'text', placeholder });
  const note = h('textarea', { rows: 2, placeholder: 'Ghi chú (bắt buộc khi từ chối)' });
  const approver = field('Người duyệt (mặc định: tài khoản máy)');
  const role = field('Reviewer team');
  const key = h('input', { type: 'file', accept: '.pem' });
  const status = h('span', { class: 'muted' });
  const act = (decision) => async (e) => {
    const buttons = e.target.parentElement.querySelectorAll('button');
    for (const b of buttons) b.disabled = true;
    try {
      const body = {
        decision,
        note: note.value,
        approver: approver.value,
        role: role.value || undefined,
      };
      if (a.requireSignatures) {
        const reviewer = a.reviewers.find(
          (item) => item.id.toLowerCase() === approver.value.replace(/^@/, '').toLowerCase(),
        );
        body.signature = await signApproval({
          ...body,
          file: key.files[0],
          keyId: reviewer?.keyId,
          taskId: a.id,
          diffHash: a.quorum.diffHash,
        });
      }
      const r = await post(`/api/projects/${project}/approvals/${a.id}`, body);
      const verb = decision === 'approve' ? 'Đã duyệt' : 'Đã từ chối';
      status.textContent = `${verb} → ${r.task.status}. Chạy lại \`haness run\` để nhập nhánh.`;
      setTimeout(rerender, 1200);
    } catch (err) {
      status.textContent = `Lỗi: ${err.message}`;
      for (const b of buttons) b.disabled = false;
    }
  };
  const gates = a.gates.map((g) => h('span', { class: `pill s-${g.status}` }, `${g.name} ${g.status}`));
  return h(
    'div',
    { class: 'card' },
    h('h3', {}, `${a.id} · ${a.title} `, pill('AWAITING_HUMAN_APPROVAL')),
    h('div', { class: 'row' }, `Quorum ${a.quorum?.count ?? 0}/${a.quorum?.minApprovals ?? 1}`),
    h('div', { class: 'row muted' }, `Required teams: ${(a.quorum?.requiredTeams ?? []).join(', ') || '—'}`),
    h(
      'div',
      { class: 'row muted' },
      `Approvals: ${
        (a.approvals ?? [])
          .map((r) => `${r.approver} (${r.role ?? 'reviewer'})${r.invalidatedAt ? ' stale' : ''}`)
          .join(', ') || '—'
      }`,
    ),
    h(
      'div',
      { class: 'row' },
      h('strong', {}, 'Lý do: '),
      ...a.reasons.map((r) => h('span', { class: 'pill s-warn' }, r)),
    ),
    h('div', { class: 'row' }, h('strong', {}, 'Cổng: '), ...(gates.length ? gates : ['—'])),
    a.evaluator
      ? h(
          'div',
          { class: 'row' },
          h('strong', {}, 'Evaluator: '),
          pill(a.evaluator.verdict),
          `confidence ${a.evaluator.confidence}`,
          (a.evaluator.issues ?? []).join('; '),
        )
      : null,
    a.arena
      ? h(
          'div',
          { class: 'row muted' },
          'Arena: ',
          a.arena.map((c) => `${c.label} ${c.score} (${c.verify})`).join(' · '),
        )
      : null,
    a.provider
      ? h(
          'div',
          { class: 'row muted' },
          `Provider: ${a.provider.name} ${a.provider.model ?? ''} ${a.provider.candidate ?? ''}`,
        )
      : null,
    h('div', { class: 'row muted mono' }, `Files: ${a.files.join(', ')}`),
    diffView(a.diff),
    approver,
    role,
    a.requireSignatures ? key : null,
    note,
    h('details', {}, h('summary', {}, 'Sandbox egress audit'), h('pre', {}, JSON.stringify(a.egress ?? [], null, 2))),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn ok', onclick: act('approve') }, 'Approve'),
      h('button', { class: 'btn bad', onclick: act('reject') }, 'Reject'),
      status,
    ),
  );
}

export async function renderApprovals({ project, rerender }) {
  if (!project) return h('div', { class: 'empty' }, 'Chọn dự án');
  const { approvals } = await get(`/api/projects/${project}/approvals`);
  const { bundles } = await get(`/api/projects/${project}/evidence`);
  const ev = h(
    'table',
    {},
    h(
      'thead',
      {},
      h('tr', {}, ...['Evidence bundle', 'Task', 'Profile', 'Digest', 'Chữ ký'].map((x) => h('th', {}, x))),
    ),
    h(
      'tbody',
      {},
      ...bundles.map((b) =>
        h(
          'tr',
          {},
          h('td', { class: 'mono' }, b.file),
          h('td', {}, b.taskId),
          h('td', {}, b.profile),
          h('td', { class: 'mono muted' }, (b.digest ?? '').slice(0, 16)),
          h('td', {}, `${b.algorithm ?? 'sha256'} `, pill(b.verified ? 'PASS' : 'FAIL')),
        ),
      ),
    ),
  );
  return h(
    'section',
    {},
    ...(approvals.length
      ? approvals.map((a) => card(a, project, rerender))
      : [h('div', { class: 'empty' }, 'Không có task chờ duyệt 🎉')]),
    h('h3', {}, 'Evidence Bundle đã ký'),
    bundles.length ? ev : h('div', { class: 'empty' }, 'Chưa có evidence'),
  );
}
