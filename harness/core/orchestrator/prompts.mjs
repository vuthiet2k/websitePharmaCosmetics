// Prompt cho provider theo vai (docs/04): đọc `.agent/prompts/<vai>.md` của dự án + task + yêu cầu sửa.
// Evaluator KHÔNG nhận transcript của Builder — chỉ task, diff và báo cáo cổng (P2/P3).
import path from 'node:path';
import { readText } from '../util/fsx.mjs';
import { diffPatch } from '../verify/git.mjs';

const ROLE_FILE = {
  builder: 'builder.md',
  evaluator: 'evaluator.md',
  'spec-test': 'spec-test.md',
  planner: 'planner.md',
};

function taskBlock(task) {
  const { history, checks, ...rest } = task;
  return `\`\`\`json\n${JSON.stringify(rest, null, 2)}\n\`\`\``;
}

export function buildPrompt(role, { root, task, attempt, rework, baseCommit, report }) {
  const guide = readText(path.join(root, '.agent', 'prompts', ROLE_FILE[role] ?? 'builder.md'), '');
  const parts = [guide.trim(), `## Task (attempt ${attempt ?? 1})`, taskBlock(task)];
  if (role === 'builder') {
    parts.push(`Bước đầu tiên: \`node harness/bin/haness.mjs discover --task ${task.id}\`, đọc mọi file trong uses.`);
    if (rework) parts.push(`## Yêu cầu sửa từ lần trước\n${rework}`);
  }
  if (role === 'evaluator') {
    const gates = (report?.gates ?? []).map((g) => `- ${g.name}: ${g.status}`).join('\n');
    const fence = '```';
    const patch = diffPatch(root, baseCommit).slice(0, 60000);
    parts.push(`## Diff so với ${String(baseCommit).slice(0, 8)}\n${fence}diff\n${patch}\n${fence}`);
    parts.push(`## Cổng tĩnh\n${gates}`);
    parts.push('Trả về JSON {"verdict":"PASS|REJECT","issues":[],"requiredRework":[],"confidence":0..1}.');
  }
  return parts.filter(Boolean).join('\n\n');
}
