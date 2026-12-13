// haness doctor: chẩn đoán máy + brain + dự án (không sửa gì). ok=false khi có lỗi chặn.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readText, readJson, exists } from './util/fsx.mjs';
import { compareVersions } from './registry.mjs';
import { loadMachine, resolveBrain, projectPaths, machineFile } from './paths.mjs';
import { loadParser } from './ast/parser.mjs';
import { openDb } from './memory/store.mjs';
import { diffLock } from './lock.mjs';
import { loadConfig } from './config.mjs';
import { loadPacks, checkPacks } from './packs-loader.mjs';
import { governanceHealth } from './governance/health.mjs';
import { parsePolyglot } from './ast/polyglot.mjs';

const HOOKS = ['pre-edit-guard', 'pre-bash-guard', 'post-read-log', 'stop-gate'];

async function sqliteFts5() {
  const db = await openDb(':memory:');
  try {
    db.exec("INSERT INTO docs VALUES ('a','b','c','xin chao')");
    return true;
  } finally {
    db.close();
  }
}

export async function doctor({ root, env = process.env, brainRoot }) {
  const checks = [];
  const add = (name, ok, detail, level = 'error') => checks.push({ name, ok, level: ok ? 'ok' : level, detail });
  add('node', compareVersions(process.versions.node, '22.13.0') >= 0, `node ${process.versions.node} (cần ≥ 22.13.0)`);
  const g = spawnSync('git', ['--version'], { encoding: 'utf8' });
  const gitVer = /(\d+\.\d+\.\d+)/.exec(g.stdout ?? '')?.[1];
  add('git', Boolean(gitVer), gitVer ? `git ${gitVer}` : 'không tìm thấy git');
  if (gitVer) add('git>=2.48', compareVersions(gitVer, '2.48.0') >= 0, 'worktree.useRelativePaths', 'warning');
  try {
    await loadParser(env);
    add('ast-parser', true, '@babel/parser');
  } catch (err) {
    add('ast-parser', false, err.message);
  }
  try {
    add('sqlite-fts5', await sqliteFts5(), 'node:sqlite + FTS5');
  } catch (err) {
    add('sqlite-fts5', false, err.message);
  }
  try {
    for (const file of ['probe.ts', 'probe.tsx', 'probe.js', 'probe.py', 'probe.go', 'probe.rs']) {
      const syntax = await parsePolyglot('', file, env);
      if (syntax.errors.length) throw new Error(`Invalid WASM grammar: ${file}`);
    }
    add('polyglot-wasm', true, 'Tree-sitter WASM: JavaScript, TypeScript/TSX, Python, Go, Rust');
  } catch (err) {
    add('polyglot-wasm', false, err.message);
  }
  const brain = brainRoot ?? resolveBrain({ env });
  add(
    'brain',
    Boolean(brain),
    brain ? `spec ${readText(path.join(brain, 'VERSION')).trim()}` : 'đặt HANESS_HOME',
    'warning',
  );
  add('machine.json', Boolean(loadMachine(env)), machineFile(env), 'warning');
  if (root) {
    const p = projectPaths(root);
    const lock = readJson(p.lock, null);
    add('project', exists(p.project), path.basename(root));
    add('lock', Boolean(lock), lock ? `spec ${lock.specVersion}` : 'thiếu harness.lock.json', 'warning');
    if (lock) {
      const drift = diffLock(root, lock);
      add(
        'lock-drift',
        drift.length === 0,
        drift.length ? drift.map((d) => `${d.file}: ${d.issue}`).join('; ') : 'khớp lock',
      );
    }
    const settings = readText(path.join(root, '.claude/settings.json'), '');
    for (const h of HOOKS) {
      const shim = path.join(root, '.claude/hooks', `${h}.mjs`);
      add(
        `hook:${h}`,
        settings.includes(`${h}.mjs`) && exists(shim),
        settings ? 'đăng ký + shim' : 'thiếu .claude/settings.json',
        'warning',
      );
    }
    try {
      const config = loadConfig(root);
      add('config', Boolean(config.adapter), `adapter ${config.adapter} (${config.$source})`);
      for (const check of await governanceHealth(root, config, env)) add(check.name, check.ok, check.detail);
      const names = readJson(p.project, {}).packs ?? [];
      if (names.length && brain) {
        const r = checkPacks({
          packs: loadPacks(brain, names),
          adapter: config.adapter,
          specVersion: readText(path.join(brain, 'VERSION')).trim(),
          config,
        });
        add('packs', r.ok, r.ok ? `${names.join(', ')}: ${r.checked} ràng buộc đạt` : r.errors.join('; '));
      }
    } catch (err) {
      add('config', false, err.message);
    }
  }
  const ok = checks.every((c) => c.level !== 'error');
  return { ok, checks };
}
