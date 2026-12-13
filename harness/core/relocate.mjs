// relocate (docs/10 §7): checklist tự động sau khi dự án đổi ổ/thư mục/máy, hoặc tách fork (--fork).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJson, writeJson, exists, readText, writeText, nowIso, randomHex } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths, loadMachine, resolveVault, vaultProjectDir } from './paths.mjs';
import { loadConfig } from './config.mjs';
import { git, isGitRepo } from './verify/git.mjs';
import { touchProjectRegistry } from './registry.mjs';
import { flushSpool } from './archiver.mjs';
import { appendEntry } from './progress-format.mjs';

const tail2 = (p) => (p ? p.split(/[\\/]/).filter(Boolean).slice(-1)[0] : '?');

/**
 * @param {{root:string, env?:object, fork?:boolean, machine?:object, scanRoots?:string[], machineName?:string}} ctx
 */
export function relocate(ctx) {
  const { root } = ctx;
  const env = ctx.env ?? process.env;
  const p = projectPaths(root);
  const config = loadConfig(root);
  const machine = ctx.machine !== undefined ? ctx.machine : loadMachine(env);
  const machineName = ctx.machineName ?? machine?.machineName ?? os.hostname();
  const local = readJson(p.machineLocal, null);
  const project = readJson(p.project);
  const steps = [];
  if (ctx.fork) {
    const oldId = project.projectId;
    project.projectId = `${project.slug}-${randomHex(3)}`;
    project.forkedFrom = oldId;
    writeJson(p.project, project);
    steps.push({ step: 'fork', from: oldId, to: project.projectId });
  }
  if (isGitRepo(root)) {
    git(root, ['worktree', 'repair'], { allowFail: true });
    git(root, ['config', 'worktree.useRelativePaths', 'true'], { allowFail: true });
    steps.push({ step: 'git-worktree-repair' });
  }
  for (const dir of config.cacheDirs ?? []) {
    const abs = path.join(root, dir);
    if (exists(abs)) {
      fs.rmSync(abs, { recursive: true, force: true });
      steps.push({ step: 'clear-cache', dir });
    }
  }
  const settings = readText(path.join(root, '.claude/settings.json'), '');
  if (settings && !/\$CLAUDE_PROJECT_DIR/.test(settings)) {
    throw new HarnessError(
      'SETTINGS_NOT_PORTABLE',
      '.claude/settings.json không dùng $CLAUDE_PROJECT_DIR — chạy haness upgrade',
    );
  }
  const machineChanged = Boolean(local) && local.machineName !== machineName;
  if (machineChanged)
    steps.push({
      step: 'machine-changed',
      note: 'kiểm tra binary native trong node_modules (cài lại nếu khác OS/CPU)',
    });
  const vault = resolveVault({ vaultId: project.vaultId, env, machine, machineLocal: local, scanRoots: ctx.scanRoots });
  if (vault) {
    const vdir = vaultProjectDir(vault.root, project.projectId);
    const flushed = flushSpool(root, vdir, project.projectId);
    if (flushed.files) steps.push({ step: 'flush-spool', files: flushed.files });
    fs.mkdirSync(vdir, { recursive: true });
    fs.appendFileSync(
      path.join(vdir, 'locations.log'),
      `${nowIso()} | ${machineName} | ${local?.lastRoot ?? '(mới)'} → ${root}\n`,
    );
    touchProjectRegistry(vault.root, { root, project, machineName, lockFile: p.lock });
    steps.push({ step: 'vault', via: vault.via });
  }
  const what = ctx.fork ? 'FORKED' : 'RELOCATED';
  const entry = appendEntry(readText(p.progress, ''), {
    task: 'HARNESS',
    status: what,
    at: nowIso(),
    summary: `${what} ${tail2(local?.lastRoot)} → ${tail2(root)}${machineChanged ? ' (máy khác)' : ''}`,
    files: ['.agent/state/machine-local.json'],
  });
  writeText(p.progress, entry.text);
  writeJson(p.machineLocal, { machineName, lastRoot: root, lastVaultRoot: vault?.root ?? null, lastSeen: nowIso() });
  return { status: 'READY', steps, projectId: project.projectId };
}
