// haness upgrade (docs/09 §5, prompt 05): nâng dự án từ spec A lên brain B trên nhánh riêng, có migration + render.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJson, readText, writeText, nowIso, walkFiles } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { compareVersions } from './registry.mjs';
import { loadFeatureList } from './state.mjs';
import { renderProject } from './render.mjs';
import { writeLock } from './lock.mjs';
import { git, isGitRepo } from './verify/git.mjs';
import { isHarnessOwned } from './verify/context.mjs';
import { brainVersion } from './init.mjs';
import { appendEntry } from './progress-format.mjs';
import { loadPacks } from './packs-loader.mjs';
import { writeArtifact, archiveContext } from './archiver.mjs';
import { locateVaultDir } from './memory/store.mjs';
import { loadConfig } from './config.mjs';
import { buildGraph } from './graph/build.mjs';

const BUSY = ['BUILDING', 'STATIC_GATE', 'TESTING', 'EVALUATING'];

/**
 * File người dùng chưa lưu. File harness tự ghi (feature_list, .agent/state…) luôn có thể lệch do Planner/Studio
 * và được backup + commit cùng bản nâng cấp, nên không chặn upgrade (pharma kẹt ở 8.0.1 vì feature_list.json).
 */
function dirtyUserFiles(root) {
  const lines = git(root, ['status', '--porcelain', '-z', '--no-renames']).stdout.split('\0').filter(Boolean);
  return lines.map((l) => l.slice(3)).filter((rel) => !isHarnessOwned(rel));
}

export function pendingMigrations(brainRoot, from, to) {
  return fs
    .readdirSync(path.join(brainRoot, 'migrations'))
    .filter((f) => /^\d+\.\d+\.\d+\.md$/.test(f))
    .map((f) => f.replace(/\.md$/, ''))
    .filter((v) => compareVersions(v, from) > 0 && compareVersions(v, to) <= 0)
    .sort(compareVersions);
}

export function conceptTerms(brainRoot, version) {
  const md = readText(path.join(brainRoot, 'migrations', `${version}.md`), '');
  const section = md.split('## Thay đổi khái niệm')[1]?.split('\n## ')[0] ?? '';
  return section
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l) && !/\|\s*Cũ\s*\|/.test(l))
    .flatMap((l) => [...l.split('|')[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]));
}

function scanConcepts(root, terms) {
  const p = projectPaths(root);
  const claude = readText(path.join(root, 'CLAUDE.md'), '').replace(
    /<!-- harness:begin[\s\S]*?harness:end[^>]*-->/g,
    '',
  );
  const targets = [
    ['CLAUDE.md (ngoài marker)', claude],
    ['decisions.md', readText(p.decisions, '').split('## Proposed')[0]],
    ['progress.txt', readText(p.progress, '').split('# RECENT')[1] ?? ''],
  ];
  const hits = [];
  for (const term of terms) for (const [where, text] of targets) if (text.includes(term)) hits.push({ term, where });
  return hits;
}

function backupAgent(root, from) {
  const ctx = archiveContext(root, { vaultDir: locateVaultDir(root) });
  const stamp = nowIso().slice(0, 10);
  const agent = projectPaths(root).agent;
  for (const rel of walkFiles(agent, { skipDirs: ['cache', 'spool', 'worktrees', 'session'] })) {
    writeArtifact(
      { ...ctx, append: false },
      `db-backups/${stamp}-pre-upgrade-${from}/.agent/${rel}`,
      fs.readFileSync(path.join(agent, rel)),
    );
  }
}

/**
 * @param {{brainRoot:string, root:string, dryRun?:boolean, branch?:boolean, force?:boolean, packs?:object[]}} opts
 */
export async function upgradeProject(opts) {
  const { brainRoot, root } = opts;
  const p = projectPaths(root);
  const lock = readJson(p.lock, null);
  if (!lock) throw new HarnessError('LOCK_MISSING', 'Chưa có harness.lock.json — chạy haness init');
  const from = lock.specVersion;
  const to = brainVersion(brainRoot);
  if (compareVersions(from, to) >= 0) return { status: 'UP_TO_DATE', from, to };
  const busy = loadFeatureList(root)
    .tasks.filter((t) => BUSY.includes(t.status))
    .map((t) => t.id);
  if (busy.length) throw new HarnessError('TASKS_BUSY', `Task đang chạy: ${busy.join(', ')}`);
  const git_ = isGitRepo(root);
  const dirty = git_ ? dirtyUserFiles(root) : [];
  if (dirty.length) throw new HarnessError('DIRTY', `git status chưa sạch: ${dirty.slice(0, 5).join(', ')}`);
  const migrations = pendingMigrations(brainRoot, from, to);
  const terms = migrations.flatMap((v) => conceptTerms(brainRoot, v));
  if (opts.dryRun) return { status: 'DRY_RUN', from, to, migrations, concepts: scanConcepts(root, terms) };
  const branch = `harness/upgrade-${from}-to-${to}`;
  if (git_ && opts.branch !== false) git(root, ['checkout', '-q', '-b', branch]);
  backupAgent(root, from);
  const applied = [];
  for (const v of migrations) {
    const script = path.join(brainRoot, 'migrations', `${v}.mjs`);
    if (fs.existsSync(script)) {
      const mod = await import(pathToFileURL(script).href);
      applied.push({ version: v, result: await mod.migrate({ root, brainRoot, env: opts.env ?? process.env }) });
    } else applied.push({ version: v, result: 'no-script' });
  }
  const project = readJson(p.project);
  const packs = opts.packs ?? loadPacks(brainRoot, undefined, root);
  const rendered = renderProject({ brainRoot, root, project, specVersion: to, packs, force: opts.force });
  rendered.lockFiles['.agent/project.json'] = { mode: 'seed' };
  writeLock(root, {
    ...lock,
    specVersion: to,
    files: { ...rendered.lockFiles },
    migrationsApplied: [...new Set([...(lock.migrationsApplied ?? []), ...migrations])],
  });
  recordUpgrade(root, from, to);
  try {
    await buildGraph(root, loadConfig(root), opts.env ?? process.env);
  } catch {
    // Non-code repos or minimal fixtures may not have scannable sources yet.
  }
  const concepts = scanConcepts(root, terms);
  if (git_ && opts.branch !== false) {
    git(root, ['add', '-A']);
    git(root, [
      '-c',
      'user.name=HANESS',
      '-c',
      'user.email=harness@haness.local',
      'commit',
      '-q',
      '-m',
      `harness: upgrade ${from} → ${to}`,
    ]);
  }
  return {
    status: 'UPGRADED',
    from,
    to,
    branch: git_ ? branch : null,
    migrations: applied,
    written: rendered.written,
    conflicts: rendered.conflicts,
    concepts,
  };
}

function recordUpgrade(root, from, to) {
  const p = projectPaths(root);
  const decisions = readText(p.decisions, '');
  const ids = [...decisions.matchAll(/D-(\d{3,})/g)].map((m) => Number(m[1]));
  const id = `D-${String((ids.length ? Math.max(...ids) : 0) + 1).padStart(3, '0')}`;
  const entry =
    `### ${id} | ${nowIso().slice(0, 10)} | Nâng harness ${from} → ${to}\nBối cảnh: Brain có phiên bản mới.\n` +
    `Quyết định: Áp migrations ${from} → ${to} (xem CHANGELOG của brain).\n` +
    'Hệ quả: Render lại file managed/sections/generated.\n';
  writeText(
    p.decisions,
    decisions.includes('\n## Proposed')
      ? decisions.replace('\n## Proposed', `\n${entry}\n## Proposed`)
      : `${decisions}\n${entry}`,
  );
  writeText(
    p.progress,
    appendEntry(readText(p.progress, ''), {
      task: 'HARNESS',
      status: `UPGRADE ${from}→${to}`,
      at: nowIso(),
      summary: `Nâng harness ${from} → ${to}`,
      files: ['.agent/harness.lock.json'],
    }).text,
  );
}
