// preflight (docs/05 §2.1): READY | RELOCATED | ENVIRONMENT_BLOCKED + checks[] + actions[].
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { readJson, writeJson, exists, readText } from './util/fsx.mjs';
import { projectPaths, loadMachine, resolveVault, resolveBrain, vaultProjectDir } from './paths.mjs';
import { loadConfig } from './config.mjs';
import { killOrphans } from './proc-utils.mjs';
import { checkFts5 } from './memory/store.mjs';
import { readRegistry, touchProjectRegistry, compareVersions } from './registry.mjs';
import { flushSpool, spoolSizeMb } from './archiver.mjs';

export function probePort(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

export function freeDiskMb(dir) {
  const s = fs.statfsSync(dir);
  return Math.floor((Number(s.bavail) * Number(s.bsize)) / (1024 * 1024));
}

function nodeOk(min, version = process.versions.node) {
  return compareVersions(version, String(min)) >= 0;
}

// Phát hiện di chuyển / fork (docs/10 §5–§6).
export function detectRelocation({
  root,
  machineLocal,
  machineName,
  registry,
  projectId,
  forkSuspectHours = 24,
  now = Date.now(),
}) {
  if (!machineLocal) return { status: 'FIRST_RUN' };
  const sameRoot = path.resolve(machineLocal.lastRoot ?? '') === path.resolve(root);
  const sameMachine = (machineLocal.machineName ?? machineName) === machineName;
  if (sameRoot && sameMachine) return { status: 'SAME' };
  const entry = registry?.projects?.[projectId];
  let possibleFork = false;
  if (entry && entry.lastKnownRoot && path.resolve(entry.lastKnownRoot) !== path.resolve(root)) {
    const ageH = (now - Date.parse(entry.lastSeen ?? 0)) / 3600000;
    const oldAlive =
      exists(path.join(entry.lastKnownRoot, '.agent', 'project.json')) &&
      readJson(path.join(entry.lastKnownRoot, '.agent', 'project.json'), {}).projectId === projectId;
    possibleFork = ageH <= forkSuspectHours && oldAlive;
  }
  return {
    status: 'RELOCATED',
    kind: sameMachine ? 'root-changed' : 'machine-changed',
    from: machineLocal.lastRoot,
    possibleFork,
  };
}

export async function runPreflight(ctx) {
  const { root } = ctx;
  const env = ctx.env ?? process.env;
  const p = projectPaths(root);
  const config = ctx.config ?? loadConfig(root);
  const machine = ctx.machine !== undefined ? ctx.machine : loadMachine(env);
  const machineName = ctx.machineName ?? machine?.machineName ?? os.hostname();
  const project = readJson(p.project);
  const checks = [];
  const actions = [];
  const add = (name, ok, detail, kind = 'ENVIRONMENT') => checks.push({ name, ok, kind: ok ? 'OK' : kind, detail });

  add(
    'node',
    nodeOk(config.runtime?.nodeMin ?? '22.13.0', ctx.nodeVersion),
    `node ${ctx.nodeVersion ?? process.versions.node}`,
  );
  const sqlite = await (ctx.checkFts5 ?? checkFts5)();
  add('sqlite-fts5', sqlite.ok, sqlite.detail);
  for (const port of config.checkPorts ?? []) {
    add(`port:${port}`, await (ctx.probePort ?? probePort)(port), 'EADDRINUSE nếu false');
  }
  const free = (ctx.freeDiskMb ?? freeDiskMb)(root);
  add('disk', free >= (config.minFreeDiskMb ?? 0), `${free} MB trống`);

  const killed = killOrphans(p.activePids);
  if (killed.length) actions.push({ action: 'kill-orphans', pids: killed });

  const machineLocal = readJson(p.machineLocal, null);
  const vault = resolveVault({ vaultId: project.vaultId, env, machine, machineLocal, scanRoots: ctx.scanRoots });
  if (vault) {
    add('vault', true, `via ${vault.via}`);
    const flushed = flushSpool(root, vaultProjectDir(vault.root, project.projectId), project.projectId);
    if (flushed.files) actions.push({ action: 'flush-spool', ...flushed });
  } else if (config.vault?.required) {
    add('vault', false, 'VAULT_MISSING: không định vị được sentinel khớp vaultId');
  } else {
    const mb = spoolSizeMb(root);
    add('vault', mb <= (config.vault?.spoolMaxMb ?? 512), `vắng mặt → spool (${mb.toFixed(1)} MB)`);
  }

  const registry = readRegistry(vault?.root);
  const reloc = detectRelocation({
    root,
    machineLocal,
    machineName,
    registry,
    projectId: project.projectId,
    forkSuspectHours: config.portability?.forkSuspectHours,
    now: ctx.now,
  });

  const spec = specStatus(root, env, machine);
  if (spec) checks.push(spec);

  const envBlocked = checks.some((c) => !c.ok && c.kind === 'ENVIRONMENT');
  let status = envBlocked ? 'ENVIRONMENT_BLOCKED' : 'READY';
  if (!envBlocked && reloc.status === 'RELOCATED') status = 'RELOCATED';
  if (status === 'READY') {
    writeJson(p.machineLocal, {
      machineName,
      lastRoot: root,
      lastVaultRoot: vault?.root ?? null,
      lastSeen: new Date().toISOString(),
    });
    if (vault) {
      touchProjectRegistry(vault.root, { root, project, machineName, lockFile: p.lock });
    }
  }
  return { status, root, checks, actions, relocation: reloc, vault: vault ? { via: vault.via } : null, machineName };
}

function specStatus(root, env, machine) {
  const brain = resolveBrain({ env, machine });
  const lock = readJson(projectPaths(root).lock, null);
  if (!brain || !lock?.specVersion) return null;
  const brainVersion = readText(path.join(brain, 'VERSION')).trim();
  const cmp = compareVersions(lock.specVersion, brainVersion);
  if (cmp >= 0) return { name: 'spec', ok: true, kind: 'OK', detail: `spec ${lock.specVersion}` };
  const major = lock.specVersion.split('.')[0] !== brainVersion.split('.')[0];
  return {
    name: 'spec',
    ok: true,
    kind: major ? 'SPEC_OUTDATED_MAJOR' : 'SPEC_OUTDATED',
    detail: `${lock.specVersion} < brain ${brainVersion}`,
    autonomyBlocked: major,
  };
}
