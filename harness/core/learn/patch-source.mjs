// Reconstruct failed source from the original Git blob and validated unified hunks; never apply a patch to checkout.
import { git } from '../verify/git.mjs';

function applyHunks(before, patch) {
  const original = before.replace(/\r\n/g, '\n').split('\n');
  if (original.at(-1) === '') original.pop();
  const output = [];
  let cursor = 0;
  let inHunk = false;
  for (const line of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line);
    if (header) {
      const position = Math.max(0, Number(header[1]) - 1);
      if (position < cursor || position > original.length) throw new Error('Invalid patch hunk position');
      output.push(...original.slice(cursor, position));
      cursor = position;
      inHunk = true;
      continue;
    }
    if (!inHunk || line.startsWith('\\')) continue;
    if (line.startsWith(' ') || line.startsWith('-')) {
      if (original[cursor] !== line.slice(1)) throw new Error('Patch context does not match historical blob');
      if (line.startsWith(' ')) output.push(original[cursor]);
      cursor += 1;
    } else if (line.startsWith('+')) output.push(line.slice(1));
  }
  if (!inHunk) throw new Error('Patch has no unified hunks');
  output.push(...original.slice(cursor));
  return `${output.join('\n')}\n`;
}

export function reconstructPatch(root, text, added = {}) {
  const sources = {};
  const provenance = {};
  for (const block of text.split(/^(?=diff --git )/m)) {
    const file = /^\+\+\+ b\/(.+)$/m.exec(block)?.[1];
    const oid = /^index ([a-f0-9]+)\.\./m.exec(block)?.[1];
    if (!file || !oid || !/^[a-f0-9]{7,64}$/.test(oid)) continue;
    const fresh = /^0+$/.test(oid);
    const blob = fresh ? { code: 0, stdout: '' } : git(root, ['cat-file', 'blob', oid], { allowFail: true });
    if (blob.code !== 0) continue;
    try {
      sources[file] = applyHunks(blob.stdout, block);
      provenance[file] = fresh ? 'new-file' : `git-blob:${oid}`;
    } catch {
      provenance[file] = 'context-unavailable';
    }
  }
  for (const [file, lines] of Object.entries(added))
    if (!sources[file]) {
      sources[file] = `${lines.join('\n')}\n`;
      provenance[file] = 'added-fragment';
    }
  return { sources, provenance };
}
