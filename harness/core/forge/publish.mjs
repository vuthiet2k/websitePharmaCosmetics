// Git Data API writes a PR branch only. Integration remains governed by review/CI; no local git push is involved.
export async function publishGitCommit(request, { branch, parent, entries, message, create = false }) {
  if (!/^[\w][\w./-]{0,255}$/.test(branch) || branch.includes('..') || branch.endsWith('/'))
    throw new Error('Invalid publication branch');
  if (!/^[a-f0-9]{40,64}$/.test(parent) || !Array.isArray(entries) || entries.length > 100)
    throw new Error('Invalid bounded publication');
  const base = await request('GET', `/git/commits/${parent}`);
  const tree = [];
  let totalBytes = 0;
  for (const entry of entries) {
    if (
      !entry.path ||
      entry.path.startsWith('/') ||
      entry.path.includes('\\') ||
      entry.path.split('/').some((p) => p === '..' || p === '.git' || p === '.agent')
    )
      throw new Error('Invalid publication path');
    if (entry.deleted) {
      tree.push({ path: entry.path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const bytes = Buffer.from(entry.content, 'base64');
    totalBytes += bytes.length;
    if (totalBytes > 8 * 1024 * 1024 || !['100644', '100755'].includes(entry.mode))
      throw new Error('Publication file budget or mode refused');
    const blob = await request('POST', '/git/blobs', { content: bytes.toString('base64'), encoding: 'base64' });
    tree.push({ path: entry.path, mode: entry.mode, type: 'blob', sha: blob.sha });
  }
  const createdTree = await request('POST', '/git/trees', { base_tree: base.tree.sha, tree });
  const commit = await request('POST', '/git/commits', {
    message: String(message).slice(0, 4096),
    tree: createdTree.sha,
    parents: [parent],
  });
  const ref = `refs/heads/${branch}`;
  if (create) await request('POST', '/git/refs', { ref, sha: commit.sha });
  else
    await request('PATCH', `/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, {
      sha: commit.sha,
      force: false,
    });
  return commit.sha;
}
