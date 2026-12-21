// Provider Abstraction Layer (docs/08 E7): run({role, prompt, budget, cwd, env, task, attempt}) →
// {exitCode, output, verdict?, usage:{inputTokens, outputTokens, costUsd}, transcriptPath, durationMs,
//  provider, model}.
import path from 'node:path';
import { writeText, ensureDir } from '../util/fsx.mjs';

export const ROLES = ['planner', 'spec-test', 'builder', 'evaluator', 'manager'];

// Quyền công cụ hẹp theo vai (docs/04 "Mapping sang công cụ cụ thể").
export const ROLE_TOOLS = {
  planner: ['Read', 'Glob', 'Grep'],
  'spec-test': ['Read', 'Glob', 'Grep', 'Write', 'Edit'],
  builder: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'MultiEdit', 'Bash'],
  evaluator: ['Read', 'Glob', 'Grep'],
  manager: ['Read', 'Glob', 'Grep'],
};

export function emptyUsage() {
  return { inputTokens: 0, outputTokens: 0, costUsd: 0 };
}

// Ước tính chi phí khi CLI không trả giá (USD / 1M token) — chỉ dùng cho telemetry/router, không phải hoá đơn.
export const PRICE_TABLE = {
  'claude-opus': { in: 15, out: 75 },
  'claude-sonnet': { in: 3, out: 15 },
  'claude-haiku': { in: 0.8, out: 4 },
  'gemini-pro': { in: 1.25, out: 10 },
  'gemini-flash': { in: 0.3, out: 2.5 },
  'gpt-5': { in: 1.25, out: 10 },
  'gpt-5-mini': { in: 0.25, out: 2 },
  replay: { in: 0, out: 0 },
};

export function estimateCost(model = '', usage = emptyUsage()) {
  const key = Object.keys(PRICE_TABLE)
    .filter((k) => model.includes(k))
    .sort((a, b) => b.length - a.length)[0];
  const price = PRICE_TABLE[key] ?? { in: 3, out: 15 };
  const input = Math.max(0, Number(usage.inputTokens ?? 0));
  const output = Math.max(0, Number(usage.outputTokens ?? 0));
  const cached = Math.min(input, Math.max(0, Number(usage.cachedTokens ?? 0)));
  const uncached = Math.max(0, input - cached);
  const cost = (uncached * price.in + cached * price.in * 0.1 + output * price.out) / 1e6;
  return Number(cost.toFixed(6));
}

// Trích verdict JSON của Evaluator từ văn bản (khối ```json hoặc object đầu tiên có "verdict").
export function extractVerdict(text = '') {
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const candidates = [...fenced, ...(text.match(/\{[\s\S]*"verdict"[\s\S]*\}/g) ?? [])];
  for (const c of candidates) {
    try {
      const v = JSON.parse(c.trim());
      if (v && ['PASS', 'REJECT'].includes(v.verdict)) return v;
    } catch {
      /* thử ứng viên tiếp */
    }
  }
  return null;
}

export function validateVerdict(v) {
  const errors = [];
  if (!v || typeof v !== 'object') return ['verdict phải là object'];
  if (!['PASS', 'REJECT'].includes(v.verdict)) errors.push('verdict ∈ PASS | REJECT');
  if (!Array.isArray(v.issues ?? [])) errors.push('issues phải là mảng');
  if (v.verdict === 'REJECT' && !(Array.isArray(v.requiredRework) && v.requiredRework.length)) {
    errors.push('REJECT bắt buộc có requiredRework cụ thể');
  }
  if (v.confidence !== undefined && (typeof v.confidence !== 'number' || v.confidence < 0 || v.confidence > 1)) {
    errors.push('confidence ∈ [0, 1]');
  }
  return errors;
}

export function saveTranscript(sessionDir, runLabel, content) {
  ensureDir(sessionDir);
  const file = path.join(sessionDir, `${runLabel}.jsonl`);
  writeText(file, content);
  return file;
}
