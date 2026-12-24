// Cổng test (docs/05 §2.3-5/6): chạy scoped `vitest related --run` cho task, fallback full suite khi cần.
import fs from 'node:fs';
import path from 'node:path';
import { isHarnessOwned } from '../context.mjs';
import { runCommandGate } from '../command-gate.mjs';
import { matchAny } from '../../util/glob.mjs';
import { walkFiles } from '../../util/fsx.mjs';
import { isBrain } from '../../paths.mjs';
import { checkFts5 } from '../../memory/store.mjs';

export const meta = { name: 'test', defaultEnabled: true, modes: ['full'] };

const VITEST_FULL_RE = /^\s*((?:npx\s+|pnpm\s+(?:exec\s+)?|yarn\s+)?vitest)\s+run\s*$/i;
const DEFAULT_SOURCE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];
const DEFAULT_TEST_PATTERNS = ['**/*.test.*', '**/*.spec.*', 'tests/**'];
const SAFE_ARG_RE = /^[A-Za-z0-9_./-]+$/;

function normalizeSafePath(rel, root) {
  if (!rel || typeof rel !== 'string') return null;
  const norm = rel.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!norm || path.isAbsolute(norm) || /^[a-zA-Z]:/.test(norm)) return null;
  if (norm.split('/').includes('..') || /[*?[\]{}]/.test(norm)) return null;
  if (root) {
    const absRoot = path.resolve(root);
    const absFile = path.resolve(absRoot, norm);
    const relCheck = path.relative(absRoot, absFile);
    if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) return null;
  }
  return norm;
}

function isSourceOrTest(rel, config) {
  const exts = config?.fileTypes?.sourceExt ?? DEFAULT_SOURCE_EXTS;
  const lower = rel.toLowerCase();
  return exts.some((ext) => lower.endsWith(ext.toLowerCase()));
}

function isTestFile(rel, config) {
  const patterns = config?.exemptions?.testFiles ?? DEFAULT_TEST_PATTERNS;
  return matchAny(rel, patterns);
}

const NO_AFFECTED_TESTS = 'none (chỉ đổi file không phải mã nguồn, không test nào tham chiếu)';
const NO_CODE_TOUCHED = 'Diff không chạm mã nguồn/test — bỏ qua test, để mốc full verify kiểm';

function changedNonSource(ctx) {
  const out = [];
  for (const entry of ctx.builderChanged ?? []) {
    if (!entry || entry.status === 'D' || entry.deleted) continue;
    const norm = normalizeSafePath(entry.path, ctx.root);
    if (!norm || isHarnessOwned(norm) || isSourceOrTest(norm, ctx.config)) continue;
    if (ctx.root && fs.existsSync(path.join(ctx.root, norm))) out.push(norm);
  }
  return out;
}

// Test nhắc tới đường dẫn hoặc tên file đã đổi (vd test đọc CLAUDE.md, ROADMAP) — vẫn được chạy thật.
function testsReferencing(root, rels, config) {
  const needles = [...new Set(rels.flatMap((rel) => [rel, path.posix.basename(rel)]))];
  return walkFiles(root, { skipDirs: ['.git', 'node_modules', '.agent'] })
    .filter((rel) => isTestFile(rel, config) && isSourceOrTest(rel, config))
    .filter((rel) => {
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      return needles.some((needle) => text.includes(needle));
    })
    .sort();
}

function importRegex(rel) {
  const base = path.posix.basename(rel).replace(/\.[^.]+$/, '');
  const stem = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:from|import)\\s*\\(?\\s*['"][^'"]*/${stem}(?:\\.[cm]?[jt]sx?)?['"]`);
}

// Module hub (≥ 3 file nguồn import) làm `vitest related` kéo gần cả bộ test: chỉ chạy test import trực tiếp.
function directPlan(ctx, files, runner) {
  const sources = files.filter((rel) => !isTestFile(rel, ctx.config));
  if (!sources.length || !ctx.root) return null;
  const texts = new Map();
  for (const rel of walkFiles(ctx.root, { skipDirs: ['.git', 'node_modules', '.agent'] })) {
    if (isSourceOrTest(rel, ctx.config)) texts.set(rel, fs.readFileSync(path.join(ctx.root, rel), 'utf8'));
  }
  const res = sources.map(importRegex);
  const importers = (re, tests) =>
    [...texts].filter(([rel, text]) => isTestFile(rel, ctx.config) === tests && re.test(text)).map(([rel]) => rel);
  if (!res.some((re) => importers(re, false).length >= (ctx.config?.verify?.hubImporters ?? 3))) return null;
  const tests = new Set(files.filter((rel) => isTestFile(rel, ctx.config)));
  for (const re of res) for (const rel of importers(re, true)) tests.add(rel);
  if (!tests.size) return null;
  const list = [...tests].sort();
  const command = `${runner} run ${list.map(quoteShellArg).join(' ')}`;
  return { mode: 'scoped-direct', command, files: list, modeLabel: `scoped-direct (hub, ${list.length} files)` };
}

function quoteShellArg(arg) {
  if (SAFE_ARG_RE.test(arg)) return arg;
  return `"${arg.replace(/(["\\$`])/g, '\\$1')}"`;
}

export function discoverVerifyScripts(root) {
  if (!root || !fs.existsSync(root)) return [];
  const hasLocalPlaywright = fs.existsSync(path.join(root, 'node_modules', 'playwright'));
  const found = [];
  const scans = [
    ['tests', /^verify-[\w.-]+\.mjs$/i],
    ['scripts', /^verify[\w.-]*\.mjs$/i],
  ];
  for (const [sub, re] of scans) {
    const dir = path.join(root, sub);
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try {
      entries = fs
        .readdirSync(dir)
        .filter((f) => re.test(f))
        .sort();
    } catch {
      continue;
    }
    for (const file of entries) {
      const full = path.join(dir, file);
      if (!hasLocalPlaywright) {
        try {
          const head = fs.readFileSync(full, 'utf8').slice(0, 2000);
          if (/findPlaywrightUrl|['"]playwright['"]/.test(head)) continue;
        } catch {
          continue;
        }
      }
      found.push(`${sub}/${file}`);
      if (found.length >= 5) return found;
    }
  }
  return found;
}

export function buildScopedTestCommand(ctx) {
  const baseCmd = ctx?.config?.commands?.test;
  if (!baseCmd || typeof baseCmd !== 'string') {
    const scripts = discoverVerifyScripts(ctx?.root);
    if (scripts.length) {
      const command = scripts.map((s) => `node ${quoteShellArg(s)}`).join(' && ');
      return { mode: 'auto-verify', command, files: scripts, modeLabel: `auto-verify (${scripts.length} scripts)` };
    }
    return { mode: 'full', command: baseCmd, files: [], modeLabel: 'full' };
  }
  if (ctx?.forceFullTest === true || ctx?.extra?.forceFullTest === true) {
    return { mode: 'full', command: baseCmd, files: [], modeLabel: 'full (milestone)' };
  }
  const match = baseCmd.match(VITEST_FULL_RE);
  const changed = Array.isArray(ctx.builderChanged) ? ctx.builderChanged : [];
  if (!match || (!ctx?.task && !ctx?.baseCommit) || changed.length === 0) {
    return { mode: 'full', command: baseCmd, files: [], modeLabel: 'full' };
  }
  const selected = new Set();
  for (const entry of changed) {
    if (!entry || entry.status === 'D' || entry.deleted) continue;
    const norm = normalizeSafePath(entry.path, ctx.root);
    if (!norm || isHarnessOwned(norm) || !isSourceOrTest(norm, ctx.config)) continue;
    if (ctx.root && !fs.existsSync(path.join(ctx.root, norm))) continue;
    selected.add(norm);
  }
  for (const allowed of ctx.task?.files_allowed ?? []) {
    const norm = normalizeSafePath(allowed, ctx.root);
    if (!norm || isHarnessOwned(norm) || !isSourceOrTest(norm, ctx.config)) continue;
    if (!isTestFile(norm, ctx.config)) continue;
    if (ctx.root && !fs.existsSync(path.join(ctx.root, norm))) continue;
    selected.add(norm);
  }
  const files = [...selected];
  const nonSource = files.length ? [] : changedNonSource(ctx);
  if (nonSource.length) {
    // Chỉ đổi tài liệu/cấu hình: chạy test có nhắc tới file đó thay vì cả bộ test (hàng chục phút).
    const refs = testsReferencing(ctx.root, nonSource, ctx.config);
    if (!refs.length) return { mode: 'none', command: null, files: [], modeLabel: NO_AFFECTED_TESTS };
    const command = `${match[1]} run ${refs.map(quoteShellArg).join(' ')}`;
    return { mode: 'scoped-ref', command, files: refs, modeLabel: `scoped-ref (${refs.length} files)` };
  }
  // Diff không còn file nguồn/test nào (kể cả file đã xoá) ⇒ bỏ qua; có thì giữ full suite cho chắc.
  const touchesCode = changed.some((e) => isSourceOrTest(String(e?.path ?? ''), ctx.config));
  if (files.length === 0 && !touchesCode) return { mode: 'skip', command: null, files: [], modeLabel: NO_CODE_TOUCHED };
  if (files.length === 0) return { mode: 'full', command: baseCmd, files: [], modeLabel: 'full' };
  const direct = directPlan(ctx, files, match[1]);
  if (direct) return direct;
  const args = files.map(quoteShellArg).join(' ');
  const command = `${match[1]} related --run --passWithNoTests ${args}`;
  return { mode: 'scoped', command, files, modeLabel: `scoped (${files.length} files)` };
}

export async function run(ctx) {
  const plan = buildScopedTestCommand(ctx);
  if (plan.mode === 'none' || plan.mode === 'skip') return { status: 'SKIP', details: plan.modeLabel };
  if (plan.command && isBrain(ctx.root)) {
    const sqlite = await checkFts5();
    if (!sqlite.ok) return { status: 'ENV', errorCode: 'SQLITE_FTS5', details: sqlite.detail };
  }
  return runCommandGate('test', ctx, { retryFlaky: true, command: plan.command, modeLabel: plan.modeLabel });
}
