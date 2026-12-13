// Native fetch REST adapter. Tokens stay on the host; redirects never receive the Authorization header.
import { assertForge, pullNumber } from './interface.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';
import { publishGitCommit } from './publish.mjs';

export function createGitHub(
  { owner, repo, apiBaseUrl = 'https://api.github.com', timeoutMs = 30000 },
  env = process.env,
) {
  if (![owner, repo].every((s) => typeof s === 'string' && /^[\w.-]+$/.test(s))) throw new Error('Invalid repository');
  const base = new URL(apiBaseUrl);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  if (base.username || base.password || (base.protocol !== 'https:' && !(local && base.protocol === 'http:')))
    throw new Error('GitHub API requires HTTPS or a loopback test server');
  const token = env.GITHUB_TOKEN;
  if (!token)
    throw new HarnessError('GITHUB_TOKEN_MISSING', 'GITHUB_TOKEN is required on the host', { exit: EXIT.ENV });
  const prefix = `/repos/${owner}/${repo}`;
  async function request(method, endpoint, data) {
    const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}${prefix}${endpoint}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'content-type': 'application/json',
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    }).catch(() => {
      throw new HarnessError('FORGE_NETWORK', 'GitHub request failed', { exit: EXIT.ENV });
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new HarnessError('FORGE_HTTP', `GitHub ${method} failed with status ${response.status}`);
    }
    if (response.status === 204) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) throw new Error('GitHub response budget exceeded');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  async function pages(endpoint) {
    const output = [];
    for (let page = 1; page <= 10; page += 1) {
      const items = await request('GET', `${endpoint}?per_page=100&page=${page}`);
      if (!Array.isArray(items)) throw new Error('GitHub list response must be an array');
      output.push(...items);
      if (items.length < 100) return output;
    }
    throw new Error('GitHub pagination budget exceeded');
  }
  return assertForge({
    name: 'github',
    owner,
    repo,
    publishCommit: (input) => publishGitCommit(request, input),
    getPull: (number) => request('GET', `/pulls/${pullNumber(number)}`),
    openPull: (data) => request('POST', '/pulls', data),
    updatePull: (number, data) => request('PATCH', `/pulls/${pullNumber(number)}`, data),
    reviewComments: (number) => pages(`/pulls/${pullNumber(number)}/comments`),
    issueComments: (number) => pages(`/issues/${pullNumber(number)}/comments`),
    createComment: (number, body) => request('POST', `/issues/${pullNumber(number)}/comments`, { body }),
    updateComment: (id, body) => request('PATCH', `/issues/comments/${pullNumber(id)}`, { body }),
    branchHead: async (branch) => {
      if (typeof branch !== 'string' || !branch || branch.length > 256) throw new Error('Invalid branch');
      return (await request('GET', `/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`)).object.sha;
    },
  });
}
