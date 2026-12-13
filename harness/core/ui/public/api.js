// Gọi API Mission Control; ghi gửi kèm token chống CSRF lấy từ thẻ meta.
const token = document.querySelector('meta[name="haness-token"]').content;

export async function get(path) {
  const res = await fetch(path, { headers: { accept: 'application/json' } });
  const body = await res.json();
  if (!res.ok) throw new Error(body.message ?? res.statusText);
  return body;
}

export async function post(path, payload) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-haness-token': token },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.message ?? res.statusText);
  return body;
}

/** Tạo phần tử DOM an toàn (chỉ textContent — dữ liệu từ repo không bao giờ được hiểu là HTML). */
export function h(tag, attrs = {}, ...children) {
  const ns = ['svg', 'g', 'rect', 'text', 'path', 'defs', 'marker', 'title'].includes(tag);
  const el = ns ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const pill = (status) => h('span', { class: `pill s-${status}` }, status);
export const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
