// haness init (prompt 01–02 tự động hoá): danh tính dự án, render templates, vendor core, lock, git config.
import path from 'node:path';
import { readJson, writeJson, exists, readText, randomHex, nowIso } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths, loadMachine } from './paths.mjs';
import { detectAdapter } from './config.mjs';
import { renderProject } from './render.mjs';
import { writeLock } from './lock.mjs';
import { git, isGitRepo } from './verify/git.mjs';
import { addTasks } from './state.mjs';
import { loadPacks } from './packs-loader.mjs';

export function slugify(name) {
  return (
    String(name)
      .replace(/^@[^/]+\//, '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

export function brainVersion(brainRoot) {
  return readText(path.join(brainRoot, 'VERSION')).trim();
}

export function makeProjectIdentity(root, { adapter, vaultId, specVersion, now = nowIso() }) {
  const pkgFile = path.join(root, 'package.json');
  const pkgName = exists(pkgFile) ? readJson(pkgFile).name : null;
  const slug = slugify(pkgName ?? path.basename(root));
  return {
    schemaVersion: 1,
    projectId: `${slug}-${randomHex(3)}`,
    slug,
    vaultId: vaultId ?? null,
    adapter,
    createdAt: now,
    createdWithSpec: specVersion,
  };
}

/**
 * @param {{brainRoot:string, root:string, adapter?:string, vaultId?:string, env?:object, force?:boolean,
 *   packs?:object[], gitConfig?:boolean}} opts
 */
export function initProject(opts) {
  const { brainRoot, root } = opts;
  const env = opts.env ?? process.env;
  const p = projectPaths(root);
  const specVersion = brainVersion(brainRoot);
  const machine = loadMachine(env);
  let project = readJson(p.project, null);
  if (!project) {
    const adapter = opts.adapter ?? detectAdapter(brainRoot, root);
    project = makeProjectIdentity(root, { adapter, vaultId: opts.vaultId ?? machine?.defaultVaultId, specVersion });
    if (opts.packs?.length) project.packs = opts.packs.map((x) => x.name);
    if (path.resolve(root) === path.resolve(brainRoot)) project.selfHosted = true;
    writeJson(p.project, project);
  } else if (opts.adapter && opts.adapter !== project.adapter) {
    throw new HarnessError(
      'ADAPTER_CHANGE',
      'Đổi adapter: sửa .agent/project.json rồi chạy "haness upgrade" (docs/07 §4)',
    );
  } else if (opts.packs?.length) {
    project = { ...project, packs: opts.packs.map((x) => x.name) };
    writeJson(p.project, project);
  }
  const packs = opts.packs?.length ? opts.packs : loadPacks(brainRoot, project.packs ?? []);
  const rendered = renderProject({ brainRoot, root, project, specVersion, packs, force: opts.force });
  if (rendered.conflicts.length && !opts.force) {
    throw new HarnessError(
      'RENDER_CONFLICT',
      `Xung đột khi render:\n${rendered.conflicts.map((c) => `${c.file}: ${c.reason}`).join('\n')}`,
      { details: rendered.conflicts },
    );
  }
  rendered.lockFiles['.agent/project.json'] = { mode: 'seed' };
  const prev = readJson(p.lock, null);
  const lock = writeLock(root, {
    specVersion,
    adapter: project.adapter,
    packs: project.packs ?? [],
    files: rendered.lockFiles,
    migrationsApplied: prev?.migrationsApplied ?? [specVersion],
  });
  if (opts.gitConfig !== false) configureGit(root);
  return { project, lock, written: rendered.written, skipped: rendered.skipped, conflicts: rendered.conflicts };
}

export function configureGit(root) {
  if (!isGitRepo(root)) git(root, ['init', '-q']);
  git(root, ['config', 'core.autocrlf', 'false']);
  git(root, ['config', 'worktree.useRelativePaths', 'true'], { allowFail: true });
  if (process.platform === 'win32') git(root, ['config', 'core.longpaths', 'true']);
}

export { addTasks };
