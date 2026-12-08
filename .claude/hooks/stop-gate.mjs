// stop-gate.mjs — Stop hook: chạy verify --mode fast; FAIL thì chặn dừng tối đa budget.stopGateMaxBlocks lần.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../harness/config.mjs';
import { findProjectRoot } from '../../harness/paths.mjs';
import { runVerify } from '../../harness/verify.mjs';

function summarize(res) {
  return res.steps.filter((s) => !s.ok).map((s) => {
    if (s.violations) return s.violations.map((v) => `- ${v.rule}: ${v.msg}`).join('\n');
    return `- ${s.step} (${s.code}):\n${String(s.tail ?? '').slice(-600)}`;
  }).join('\n');
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const root = findProjectRoot(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  if (!root || process.env.HARNESS_ROLE === 'human') process.exit(0);
  const counter = path.join(root, '.agent', 'state', 'session', 'stop-blocks.json');
  const state = fs.existsSync(counter) ? JSON.parse(fs.readFileSync(counter, 'utf8')) : {};
  const key = input.session_id ?? 'default';
  const used = state[key] ?? 0;
  const max = loadConfig(root).budget.stopGateMaxBlocks;
  const res = await runVerify(root, 'fast');
  if (res.status !== 'FAIL') {
    if (res.status === 'ENVIRONMENT_BLOCKED') process.stderr.write('[stop-gate] lỗi môi trường — cho dừng, hãy báo người.\n');
    process.exit(0);
  }
  if (used >= max) {
    process.stderr.write(`[stop-gate] đã chặn ${used}/${max} lần — cho dừng, verify vẫn FAIL.\n`);
    process.exit(0);
  }
  fs.mkdirSync(path.dirname(counter), { recursive: true });
  fs.writeFileSync(counter, JSON.stringify({ ...state, [key]: used + 1 }) + '\n');
  process.stderr.write(`[GUARDRAIL] verify --mode fast FAIL (lần ${used + 1}/${max}). Sửa rồi mới dừng:\n${summarize(res)}\n`);
  process.exit(2);
} catch (err) {
  process.stderr.write(`[HARNESS-INTERNAL] stop-gate: ${err.message}\n`);
  process.exit(0);
}
