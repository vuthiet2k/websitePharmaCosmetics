// Agent-Readiness Score (ADR-0012): 0–100 trên 7 tiêu chí đo được, mỗi tiêu chí kèm gợi ý cải thiện cụ thể.
import { collectFacts } from './collect.mjs';

const CORE_GATES = ['tamper', 'scope', 'content', 'architecture', 'duplicate', 'lint', 'typecheck', 'test'];

function criterion(id, max, parts) {
  const got = parts.reduce((s, p) => s + (p.ok ? p.points : 0), 0);
  return {
    id,
    score: Math.min(max, got),
    max,
    checks: parts.map(({ name, ok, points }) => ({ name, ok, points })),
    suggestions: parts.filter((p) => !p.ok && p.fix).map((p) => p.fix),
  };
}

export const CRITERIA = {
  config: (f) =>
    criterion('config', 15, [
      { name: 'harness kích hoạt', ok: f.harness, points: 6, fix: 'Chạy `haness init` để sinh config, lock, hook' },
      {
        name: 'lock spec',
        ok: Boolean(f.lock),
        points: 4,
        fix: 'Thiếu .agent/harness.lock.json — chạy `haness upgrade`',
      },
      {
        name: 'không lệch lock',
        ok: f.lockDrift === 0,
        points: 5,
        fix: 'File managed bị sửa tay — `haness doctor` để xem',
      },
    ]),
  tests: (f) => {
    const ratio = f.code ? f.tests / f.code : 0;
    return criterion('tests', 20, [
      { name: 'có test', ok: f.tests > 0, points: 6, fix: 'Thêm test tự động (tests/ hoặc *.test.*)' },
      {
        name: 'lệnh test',
        ok: Boolean(f.config.commands?.test),
        points: 6,
        fix: 'Khai báo commands.test trong overrides',
      },
      {
        name: 'tỉ lệ test/code ≥ 0.3',
        ok: ratio >= 0.3,
        points: 8,
        fix: `Tỉ lệ test/code ${ratio.toFixed(2)} — viết thêm test`,
      },
    ]);
  },
  isolation: (f) =>
    criterion('isolation', 10, [
      {
        name: 'gitignore trạng thái máy',
        ok: /\.agent\/state/.test(f.gitignore) && /\.agent\/worktrees/.test(f.gitignore),
        points: 5,
        fix: 'Thêm vùng ignore của harness vào .gitignore (`haness upgrade` render lại)',
      },
      { name: 'git', ok: f.gitRepo, points: 3, fix: 'Khởi tạo git — worktree/merge queue cần git' },
      {
        name: 'test cô lập DB',
        ok: !f.config.commands?.testEnv || JSON.stringify(f.config.commands.testEnv).includes('{{TMP_DB}}'),
        points: 2,
        fix: 'commands.testEnv nên dùng {{TMP_DB}} để test không chạm DB thật',
      },
    ]),
  graph: (f) =>
    criterion('graph', 10, [
      { name: 'capabilities.json', ok: f.capabilities, points: 4, fix: 'Chạy `haness discover`' },
      { name: 'knowledge graph', ok: Boolean(f.graph?.files), points: 4, fix: 'Chạy `haness graph build`' },
      {
        name: 'graph mới',
        ok: Boolean(f.graph && (!f.graph.head || Date.parse(f.graph.builtAt) >= Date.parse(f.graph.head))),
        points: 2,
        fix: 'Graph cũ hơn commit cuối — `haness graph build`',
      },
    ]),
  hooks: (f) =>
    criterion('hooks', 15, [
      {
        name: '4 hook',
        ok: f.hooks.length === 4,
        points: 8,
        fix: `Thiếu hook: ${4 - f.hooks.length} — \`haness upgrade\``,
      },
      {
        name: 'hook đăng ký',
        ok: f.hooksRegistered.length === 4,
        points: 7,
        fix: '.claude/settings.json chưa đăng ký đủ hook (dùng MCP `haness mcp` cho agent khác)',
      },
    ]),
  portability: (f) =>
    criterion('portability', 15, [
      {
        name: 'không đường dẫn tuyệt đối',
        ok: f.absHits.length === 0,
        points: 8,
        fix: `Đường dẫn tuyệt đối: ${f.absHits.slice(0, 3).join(', ')} — thay bằng tương đối`,
      },
      {
        name: 'danh tính dự án',
        ok: Boolean(f.project?.projectId),
        points: 4,
        fix: 'Thiếu .agent/project.json',
      },
      { name: 'vault định vị được', ok: f.vault, points: 3, fix: 'Gắn ổ vault (.agent-hdd) hoặc đặt HANESS_VAULT' },
    ]),
  gates: (f) => {
    const enabled = f.config.gates?.enabled ?? [];
    const missing = CORE_GATES.filter((g) => !enabled.includes(g));
    const c = f.config.commands ?? {};
    return criterion('gates', 15, [
      {
        name: 'đủ cổng lõi',
        ok: f.harness && missing.length === 0,
        points: 6,
        fix: `Bật cổng: ${missing.join(', ') || 'kích hoạt harness'}`,
      },
      {
        name: 'lint + typecheck',
        ok: Boolean(c.lint && c.typecheck),
        points: 5,
        fix: 'Khai báo commands.lint và commands.typecheck',
      },
      {
        name: 'luật kiến trúc',
        ok: Boolean(f.config.architecture?.boundaries?.length || f.config.architecture?.forbidCycles),
        points: 4,
        fix: 'Khai báo architecture.boundaries hoặc forbidCycles',
      },
    ]);
  },
};

const GRADES = [
  [90, 'A'],
  [75, 'B'],
  [60, 'C'],
  [40, 'D'],
];
const grade = (s) => GRADES.find(([min]) => s >= min)?.[1] ?? 'F';

/** @returns {{score:number, grade:string, criteria:object[], suggestions:string[]}} */
export function scoreRepo(root, opts = {}) {
  const facts = collectFacts(root, opts);
  const criteria = Object.values(CRITERIA).map((fn) => fn(facts));
  const score = criteria.reduce((s, c) => s + c.score, 0);
  const suggestions = criteria
    .map((c) => ({ c, lost: c.max - c.score }))
    .filter((x) => x.lost > 0)
    .sort((a, b) => b.lost - a.lost)
    .flatMap((x) => x.c.suggestions);
  return {
    score,
    grade: grade(score),
    criteria,
    suggestions,
    facts: { files: facts.files, code: facts.code, tests: facts.tests },
  };
}
