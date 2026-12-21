// Điểm vào chung của 4 hook. Đọc JSON stdin, định vị PROJECT_ROOT, fail-closed: lỗi nội bộ → exit 2.
import path from 'node:path';
import { findProjectRoot } from '../paths.mjs';
import { exists } from '../util/fsx.mjs';
import { loadConfig } from '../config.mjs';
import { checkEdit } from './pre-edit-guard.mjs';
import { checkBash } from './pre-bash-guard.mjs';
import { logRead } from './post-read-log.mjs';
import { onStop } from './stop-gate.mjs';

export async function readStdin(stream = process.stdin) {
  let data = '';
  for await (const chunk of stream) data += chunk;
  return data.trim() ? JSON.parse(data) : {};
}

/**
 * Chạy hook theo tên; trả {code, stderr}. Không gọi process.exit để test được.
 */
export async function dispatchHook(name, payload, { env = process.env, cwd = process.cwd() } = {}) {
  let root = findProjectRoot(payload.cwd ?? cwd, env);
  const claudeDir = env.CLAUDE_PROJECT_DIR;
  if (!root && claudeDir && exists(path.join(claudeDir, '.agent', 'project.json'))) root = path.resolve(claudeDir);
  if (!root) {
    // Ngoài dự án đã kích hoạt harness: không có luật để áp. post-read/stop cho qua; ghi file thì cho qua.
    return { code: 0, stderr: '' };
  }
  const config = loadConfig(root);
  const role = env.HARNESS_ROLE || 'builder';
  if (name === 'pre-edit-guard') {
    const r = await checkEdit(payload, { root, config, env });
    return r.decision === 'block' ? { code: 2, stderr: r.reason } : { code: 0, stderr: '' };
  }
  if (name === 'pre-bash-guard') {
    const r = checkBash(payload.tool_input?.command ?? '', { config, role });
    return r.decision === 'block' ? { code: 2, stderr: r.reason } : { code: 0, stderr: '' };
  }
  if (name === 'post-read-log') {
    logRead(payload, { root });
    return { code: 0, stderr: '' };
  }
  if (name === 'stop-gate') {
    const r = await onStop({ root, config, env });
    return r.decision === 'block' ? { code: 2, stderr: r.reason } : { code: 0, stderr: r.reason ?? '' };
  }
  throw new Error(`Hook không biết: ${name}`);
}

export async function runHook(name) {
  let result;
  try {
    const payload = await readStdin();
    result = await dispatchHook(name, payload);
  } catch (err) {
    result = { code: 2, stderr: `[HARNESS-INTERNAL] ${name}: ${err.code ?? ''} ${err.message}` };
  }
  if (result.stderr) process.stderr.write(`${result.stderr}\n`);
  process.exitCode = result.code;
}
