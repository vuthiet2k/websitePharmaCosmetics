// Thu thập dữ kiện đo được của một repo bất kỳ (có hoặc chưa có harness) cho Agent-Readiness Score.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, exists, walkFiles } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { loadConfig, CONFIG_FILE } from '../config.mjs';
import { readLock, diffLock } from '../lock.mjs';
import { checkG12, addedLines } from '../rules/content-rules.mjs';
import { git, isGitRepo } from '../verify/git.mjs';
import { locateVaultDir } from '../memory/store.mjs';

const CODE = /\.(mjs|cjs|js|jsx|ts|tsx|vue|py|go|rs|java|kt|rb|php|cs|swift)$/;
const TEST = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/;
const SKIP = ['.git', 'node_modules', '.agent', 'dist', 'build', 'coverage', 'vendor', '.venv', 'target', 'harness'];
export const HOOKS = ['pre-edit-guard', 'pre-bash-guard', 'post-read-log', 'stop-gate'];

function trackedFiles(root) {
  if (isGitRepo(root)) {
    const r = git(root, ['ls-files', '-z'], { allowFail: true });
    if (r.code === 0) return r.stdout.split('\0').filter(Boolean);
  }
  return walkFiles(root, { skipDirs: SKIP });
}

export function collectFacts(root, { env = process.env } = {}) {
  const p = projectPaths(root);
  const files = trackedFiles(root).filter((f) => !SKIP.some((d) => f.startsWith(`${d}/`)));
  const code = files.filter((f) => CODE.test(f));
  const tests = code.filter((f) => TEST.test(f));
  const harness = exists(path.join(root, CONFIG_FILE)) && exists(p.project);
  const config = loadConfig(root);
  const lock = harness ? readLock(root) : null;
  const settings = readJson(path.join(root, '.claude', 'settings.json'), null);
  const settingsText = settings ? JSON.stringify(settings) : '';
  const absHits = [];
  for (const f of files.filter((x) => /\.(mjs|cjs|js|ts|tsx|vue|json|md|py|go|ya?ml|toml)$/.test(x))) {
    if (absHits.length >= 20) break;
    let text;
    try {
      text = fs.readFileSync(path.join(root, f), 'utf8');
    } catch {
      continue;
    }
    if (text.length > 400000) continue;
    for (const v of checkG12(f, addedLines('', text), config)) absHits.push(`${f}:${v.line}`);
  }
  const gitignore = fs.existsSync(path.join(root, '.gitignore'))
    ? fs.readFileSync(path.join(root, '.gitignore'), 'utf8')
    : '';
  const graph = readJson(path.join(p.state, 'graph.json'), null);
  const head = isGitRepo(root) ? git(root, ['log', '-1', '--format=%cI'], { allowFail: true }).stdout.trim() : '';
  return {
    harness,
    config,
    files: files.length,
    code: code.length - tests.length,
    tests: tests.length,
    lock,
    lockDrift: lock ? diffLock(root, lock).length : null,
    project: readJson(p.project, null),
    hooks: HOOKS.filter((h) => exists(path.join(root, '.claude', 'hooks', `${h}.mjs`))),
    hooksRegistered: HOOKS.filter((h) => settingsText.includes(h)),
    absHits,
    gitignore,
    capabilities: exists(p.capabilities),
    graph: graph ? { files: Object.keys(graph.files).length, builtAt: graph.builtAt, head } : null,
    featureList: readJson(p.featureList, null),
    progress: exists(p.progress),
    vault: harness ? Boolean(locateVaultDir(root, env)) : false,
    gitRepo: isGitRepo(root),
  };
}
