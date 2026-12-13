// Định dạng progress.txt / decisions.md (docs/02 §4). Thuần, không I/O.
const DIGEST_HEAD =
  '# DIGEST (tối đa 60 dòng — mỗi dòng 1 entry đã archive: S-id | task | ngày | trạng thái | tóm tắt)';
const RECENT_HEAD = '# RECENT (giữ 5 entry toàn văn — archiver đẩy entry cũ sang HDD)';

export function parseProgress(text = '') {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const digest = [];
  const entries = [];
  let section = null;
  let current = null;
  for (const line of lines) {
    if (line.startsWith('# DIGEST')) {
      section = 'digest';
      continue;
    }
    if (line.startsWith('# RECENT')) {
      section = 'recent';
      continue;
    }
    if (section === 'digest' && line.trim()) digest.push(line.trim());
    if (section === 'recent') {
      if (line.startsWith('## ')) {
        current = { header: line, body: [] };
        entries.push(current);
      } else if (current) current.body.push(line);
    }
  }
  for (const e of entries) {
    while (e.body.length && !e.body[e.body.length - 1].trim()) e.body.pop();
    const [id, task, at, status] = e.header
      .slice(3)
      .split('|')
      .map((s) => s.trim());
    Object.assign(e, { id, task, at, status });
    e.summary = (e.body.find((l) => l.startsWith('Summary:')) ?? '').replace('Summary:', '').trim();
  }
  return { digest, entries };
}

export function renderProgress({ digest, entries }) {
  const body = entries.map((e) => [e.header, ...e.body].join('\n')).join('\n\n');
  return `${DIGEST_HEAD}\n${digest.join('\n')}${digest.length ? '\n' : ''}\n${RECENT_HEAD}\n${body}\n`;
}

export function digestLine(entry) {
  const date = (entry.at ?? '').slice(0, 10);
  return [entry.id, entry.task, date, entry.status, entry.summary].join(' | ');
}

export function monthOf(entry) {
  const m = /^(\d{4}-\d{2})/.exec(entry.at ?? '');
  return m ? m[1] : 'unknown';
}

/**
 * Nén cơ học: giữ `keep` entry gần nhất; entry cũ → digest (≤ digestMax) + bản toàn văn để archive.
 * @returns {{text:string, archived:Array<{month:string, text:string}>, overflowDigest:string[]}}
 */
export function compactProgress(text, { keep = 5, digestMax = 60 } = {}) {
  const parsed = parseProgress(text);
  const old = parsed.entries.slice(0, Math.max(0, parsed.entries.length - keep));
  const recent = parsed.entries.slice(old.length);
  const digest = [...parsed.digest, ...old.map(digestLine)];
  const overflowDigest = digest.length > digestMax ? digest.splice(0, digest.length - digestMax) : [];
  const archived = old.map((e) => ({ month: monthOf(e), text: [e.header, ...e.body].join('\n') }));
  return { text: renderProgress({ digest, entries: recent }), archived, overflowDigest };
}

export function nextSessionId(text) {
  const ids = [...text.matchAll(/S-(\d{4,})/g)].map((m) => Number(m[1]));
  return `S-${String((ids.length ? Math.max(...ids) : 0) + 1).padStart(4, '0')}`;
}

export function appendEntry(text, { task, status, at, summary, files = [], gotchas = '(không)', next = '' }) {
  const parsed = parseProgress(text);
  const id = nextSessionId(text);
  parsed.entries.push({
    header: `## ${id} | ${task} | ${at} | ${status}`,
    body: [`Summary: ${summary}`, `Files: ${files.join(', ')}`, `Gotchas: ${gotchas}`, `Next: ${next}`],
  });
  return { text: renderProgress(parsed), id };
}

// Tách các mục dưới "## Superseded" để archive (docs/02 §4).
export function splitSuperseded(text = '') {
  const idx = text.indexOf('\n## Superseded');
  if (idx < 0) return { text, superseded: '' };
  const head = text.slice(0, idx + '\n## Superseded'.length);
  const rest = text.slice(idx + '\n## Superseded'.length);
  const superseded = rest.trim();
  return { text: `${head}\n`, superseded };
}
