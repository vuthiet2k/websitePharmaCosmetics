// Failure Miner (`haness learn`, ADR-0011): gom cụm lỗi lặp lại từ transitions.log + failed-diffs, sinh đề xuất nâng
// cấp Brain có cấu trúc (rule bannedPatterns, mục rubric, bản nháp ADR). Không tự áp dụng: người duyệt quyết định.
import fs from 'node:fs';
import path from 'node:path';
import { nowIso, readJson, walkFiles } from '../util/fsx.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { loadSources } from './sources.mjs';
import { storeProposal } from './store.mjs';
import { mineAstPatterns } from './ast-miner.mjs';
import { cleanHistory, calibrateProposals } from './counterfactual.mjs';

/** Chuẩn hoá thông điệp lỗi để gom cụm: bỏ số, chuỗi trong nháy, đường dẫn, khoảng trắng thừa. */
export function normalizeMessage(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/(['"`]).*?\1/g, '<s>')
    .replace(/[\w.-]*[\\/][\w./\\-]+/g, '<path>')
    .replace(/\d+(\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** Chuẩn hoá một dòng code để so khớp giữa các diff (bỏ khoảng trắng đầu/cuối, gộp khoảng trắng). */
export function normalizeLine(line) {
  return line.trim().replace(/\s+/g, ' ');
}

const TRIVIAL = /^(\/\/.*|\/?\*.*|[{}()[\];,]*|import .*|export \{.*\}.*|return;?|else|\} else \{|['"`].*['"`],?)$/;

export function clusterFailures(failures, { minClusterSize = 2, maxExamples = 3 } = {}) {
  const groups = new Map();
  for (const f of failures) {
    const key = `${f.kind}:${f.gate ?? ''}:${normalizeMessage(f.detail)}`;
    const g = groups.get(key) ?? {
      kind: f.kind,
      gate: f.gate ?? null,
      signature: normalizeMessage(f.detail),
      count: 0,
      tasks: new Set(),
      examples: [],
    };
    g.count += 1;
    g.tasks.add(f.taskId);
    if (g.examples.length < maxExamples && !g.examples.includes(f.detail)) g.examples.push(f.detail);
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.count >= minClusterSize)
    .sort((a, b) => b.count - a.count || a.signature.localeCompare(b.signature))
    .map((g, i) => ({ id: `C${i + 1}`, ...g, tasks: [...g.tasks].sort() }));
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Regex chịu khoảng trắng & số khác nhau, neo theo nội dung dòng. */
export function lineToRegex(line) {
  return escapeRegex(line).replace(/\d+/g, '\\d+').replace(/ /g, '\\s*');
}

function appliesToFor(files) {
  const exts = [...new Set(files.map((f) => path.extname(f)).filter(Boolean))].sort();
  const dirs = [...new Set(files.map((f) => f.split('/').slice(0, -1).join('/')))];
  const common =
    dirs.length === 1 && dirs[0]
      ? dirs[0]
      : dirs.reduce((a, b) => {
          let i = 0;
          const [x, y] = [a.split('/'), b.split('/')];
          while (i < x.length && x[i] === y[i]) i += 1;
          return x.slice(0, i).join('/');
        }, dirs[0] ?? '');
  const prefix = common ? `${common}/**/` : '**/';
  return exts.length ? exts.map((e) => `${prefix}*${e}`) : [`${prefix}*`];
}

/** Dòng code có trong diff thất bại của ≥ minPatternTasks task khác nhau và không có trong code hiện tại. */
export function minePatterns(patches, accepted, { minPatternTasks = 2, isSource = () => true } = {}) {
  const byLine = new Map();
  for (const p of patches) {
    for (const [file, lines] of Object.entries(p.added)) {
      if (!isSource(file) || /(^|\/)(tests?|__tests__)\/|\.(test|spec)\./.test(file)) continue;
      for (const raw of lines) {
        const line = normalizeLine(raw);
        if (line.length < 8 || TRIVIAL.test(line)) continue;
        const e = byLine.get(line) ?? { line, tasks: new Set(), files: new Set(), occurrences: 0 };
        e.tasks.add(p.taskId);
        e.files.add(file);
        e.occurrences += 1;
        byLine.set(line, e);
      }
    }
  }
  return [...byLine.values()]
    .filter((e) => e.tasks.size >= minPatternTasks && !accepted.has(e.line))
    .sort((a, b) => b.tasks.size - a.tasks.size || b.occurrences - a.occurrences || a.line.localeCompare(b.line))
    .map((e) => ({ line: e.line, tasks: [...e.tasks].sort(), files: [...e.files].sort(), occurrences: e.occurrences }));
}

/** Chỉ khai thác mẫu trong mã nguồn dự án (đuôi `fileTypes.scan`), không trong `.agent/`, `harness/`, `.claude/`. */
export function sourceFilter(config) {
  const exts = new Set(config.fileTypes?.scan ?? ['.js', '.mjs', '.ts']);
  return (file) => exts.has(path.extname(file)) && !/^(\.agent|harness|\.claude)\//.test(file);
}

/** Tập dòng (đã chuẩn hoá) đang có trong mã nguồn hiện tại — mẫu đã được chấp nhận thì không cấm. */
export function acceptedLines(root, config) {
  const set = new Set();
  const roots = [...(config.sourceRoots?.code ?? []), ...(config.sourceRoots?.serviceLayer ?? [])];
  for (const r of [...new Set(roots.filter((x) => x && !/[*?]/.test(x)))]) {
    const dir = path.join(root, r);
    for (const f of walkFiles(dir)) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const l of text.split('\n')) set.add(normalizeLine(l));
    }
  }
  return set;
}

export function buildProposals({ clusters, patterns, gateOf }) {
  const proposals = [];
  patterns.forEach((p, i) => {
    proposals.push({
      type: 'bannedPattern',
      id: `P${i + 1}`,
      rule: {
        appliesTo: appliesToFor(p.files),
        regex: lineToRegex(p.line),
        message: `Mẫu đã gây lỗi lặp lại ở ${p.tasks.length} task (${gateOf(p.tasks)}) — xem proposal learn`,
      },
      support: { tasks: p.tasks, occurrences: p.occurrences, sample: p.line },
    });
  });
  clusters
    .filter((c) => c.kind === 'reject')
    .forEach((c, i) => {
      proposals.push({
        type: 'rubric',
        id: `R${i + 1}`,
        item: `Kiểm tra trước khi PASS: ${c.examples[0]}`,
        support: { cluster: c.id, count: c.count, tasks: c.tasks },
      });
    });
  return proposals;
}

/** @returns {Promise<object>} proposal (đã ghi `.agent/state/proposals/<id>.json|md` + vault `proposals/`). */
export async function learn(root, config, { env, vaultDir, now = nowIso() } = {}) {
  const opts = { minClusterSize: 2, minPatternTasks: 2, maxExamples: 3, ...(config.learn ?? {}) };
  const vdir = vaultDir === undefined ? locateVaultDir(root, env) : vaultDir;
  const src = loadSources(root, { vaultDir: vdir, env });
  const clusters = clusterFailures(src.failures, opts);
  const patterns = minePatterns(src.patches, acceptedLines(root, config), { ...opts, isSource: sourceFilter(config) });
  const gateOf = (tasks) => {
    const gates = new Set(src.failures.filter((f) => tasks.includes(f.taskId) && f.gate).map((f) => f.gate));
    return [...gates].sort().join(', ') || 'không rõ cổng';
  };
  const ast = await mineAstPatterns(src.patches, { ...opts, isSource: sourceFilter(config), env });
  const candidates = [...buildProposals({ clusters, patterns, gateOf }), ...ast].slice(
    0,
    opts.maxPatternCandidates ?? 32,
  );
  const refs = [...new Set(['HEAD', config.orchestrator?.integrationBranch].filter(Boolean))];
  const clean = cleanHistory(root, { replayCommits: opts.replayCommits ?? 50, isSource: sourceFilter(config), refs });
  const calibrated = await calibrateProposals(candidates, {
    clean,
    failed: src.patches,
    maxFalsePositiveRate: opts.maxFalsePositiveRate ?? 0,
    env,
  });
  const proposals = calibrated.accepted;
  const id = `L-${now.replace(/[-:]/g, '').replace(/\..*$/, '')}`;
  const lock = readJson(path.join(root, '.agent', 'harness.lock.json'), {});
  const rules = proposals.filter((p) => p.type === 'bannedPattern').map((p) => p.rule);
  const astRules = proposals.filter((p) => p.type === 'astPattern').map((p) => p.rule);
  const rulePatch = {};
  if (rules.length) rulePatch['+bannedPatterns'] = rules;
  if (astRules.length) rulePatch['+astPatterns'] = astRules;
  const result = {
    schema: 2,
    id,
    createdAt: now,
    specVersion: lock.specVersion ?? null,
    sources: { transitions: src.transitions.length, failures: src.failures.length, failedDiffs: src.patches.length },
    clusters,
    proposals,
    rejected: calibrated.rejected,
    overridesPatch: Object.keys(rulePatch).length ? { rules: rulePatch } : null,
  };
  return storeProposal(root, result, config, env, vdir);
}
