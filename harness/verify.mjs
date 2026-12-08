// verify.mjs — cổng kiểm định: luật nội dung trên file đổi + commands.* (docs/05 §2). --mode fast|full.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';
import { checkContent, checkPath, matchAny } from './content-rules.mjs';
import { classify } from './error-classifier.mjs';
import { findProjectRoot } from './paths.mjs';
import { runWithTreeTimeout } from './proc-utils.mjs';

const git = (root, args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout ?? '';

/** File đã đổi/mới so với HEAD (bỏ file đã xoá). */
export function changedFiles(root, run = git) {
  return run(root, ['status', '--porcelain', '-uall']).split('\n').filter(Boolean)
    .map((l) => ({ code: l.slice(0, 2), file: l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop() }))
    .filter((c) => !c.code.includes('D'))
    .map((c) => ({ file: c.file, isNew: c.code === '??' || c.code.includes('A') }));
}

export function ruleViolations(root, config, changes, readHead) {
  const inScope = (f) => matchAny(f, [...config.sourceRoots.code, 'harness/'].map((d) => `${d.replace(/\/$/, '')}/**`));
  const out = [];
  for (const { file, isNew } of changes.filter((c) => inScope(c.file))) {
    const abs = path.join(root, file);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    const before = isNew ? null : readHead(file);
    const pathRules = checkPath(config, file, { isNew, role: 'human' });
    out.push(...pathRules, ...checkContent(config, file, fs.readFileSync(abs, 'utf8'), before));
  }
  return out;
}

export function commandsFor(config, mode) {
  const keys = mode === 'full' ? ['lint', 'typecheck', 'test', 'build'] : ['lint'];
  return keys.filter((k) => config.commands[k]).map((k) => ({ step: k, cmd: config.commands[k] }));
}

export async function runVerify(root, mode = 'fast', deps = {}) {
  const config = loadConfig(root);
  const run = deps.run ?? ((cmd) => runWithTreeTimeout(cmd, [], { cwd: root, shell: true, root }));
  const readHead = deps.readHead ?? ((f) => git(root, ['show', `HEAD:${f}`]));
  const steps = [];
  const violations = ruleViolations(root, config, (deps.changes ?? changedFiles)(root), readHead);
  steps.push({ step: 'rules', ok: violations.length === 0, violations });
  for (const { step, cmd } of commandsFor(config, mode)) {
    const res = await run(cmd);
    const cls = classify(res.stderr + res.stdout, res.code, config);
    const tail = (res.stdout + res.stderr).slice(-1500);
    steps.push({ step, ok: res.code === 0, kind: cls.kind, code: cls.code, tail });
    if (cls.kind === 'ENVIRONMENT') return { status: 'ENVIRONMENT_BLOCKED', mode, steps };
  }
  return { status: steps.every((s) => s.ok) ? 'PASS' : 'FAIL', mode, steps };
}

const EXIT = { PASS: 0, FAIL: 1, ENVIRONMENT_BLOCKED: 3 };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = findProjectRoot();
  const i = process.argv.indexOf('--mode');
  const res = await runVerify(root, i > 0 ? process.argv[i + 1] : 'fast');
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  process.exitCode = EXIT[res.status] ?? 70;
}
