// Glob → RegExp tối giản, đủ cho luật harness: **, *, ?, [..], {a,b}. So khớp trên đường dẫn '/'.
// Không phụ thuộc runtime ngoài (core phải chạy được khi vendored vào dự án).
const cache = new Map();

export function globToRegExp(glob) {
  if (cache.has(glob)) return cache.get(glob);
  let re = '';
  let i = 0;
  let braceDepth = 0;
  while (i < glob.length) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const atSegStart = i === 0 || glob[i - 1] === '/';
        const slashAfter = glob[i + 2] === '/';
        if (atSegStart && slashAfter) {
          re += '(?:.*/)?';
          i += 3;
          continue;
        }
        re += '.*';
        i += 2;
        continue;
      }
      re += '[^/]*';
      i += 1;
      continue;
    }
    if (c === '?') {
      re += '[^/]';
      i += 1;
      continue;
    }
    if (c === '[') {
      const end = glob.indexOf(']', i);
      if (end > i) {
        re += glob.slice(i, end + 1).replace(/^\[!/, '[^');
        i = end + 1;
        continue;
      }
    }
    if (c === '{') {
      braceDepth += 1;
      re += '(?:';
      i += 1;
      continue;
    }
    if (c === '}' && braceDepth > 0) {
      braceDepth -= 1;
      re += ')';
      i += 1;
      continue;
    }
    if (c === ',' && braceDepth > 0) {
      re += '|';
      i += 1;
      continue;
    }
    re += /[.+^$()|\\]/.test(c) ? `\\${c}` : c;
    i += 1;
  }
  const out = new RegExp(`^${re}$`);
  cache.set(glob, out);
  return out;
}

// Mẫu kết thúc bằng '/' = cả thư mục. Mẫu không có '/' khớp theo basename ở mọi cấp.
export function matchGlob(relPath, glob) {
  const p = relPath.split('\\').join('/').replace(/^\.\//, '');
  if (glob.endsWith('/')) return p.startsWith(glob) || p === glob.slice(0, -1);
  if (!glob.includes('/')) return globToRegExp(glob).test(p.split('/').pop()) || globToRegExp(glob).test(p);
  return globToRegExp(glob).test(p);
}

export function matchAny(relPath, globs = []) {
  return (globs ?? []).some((g) => g && matchGlob(relPath, g));
}
