// Ba mỏ neo định vị lúc chạy (docs/10 §2): PROJECT_ROOT, BRAIN, VAULT. Không ghi đường dẫn tuyệt đối vào file theo dõi.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJson, exists, ensureDir } from './util/fsx.mjs';

export const SENTINEL = '.agent-hdd';

export function projectPaths(root) {
  const agent = path.join(root, '.agent');
  const state = path.join(agent, 'state');
  return {
    root,
    agent,
    state,
    session: path.join(state, 'session'),
    project: path.join(agent, 'project.json'),
    featureList: path.join(agent, 'feature_list.json'),
    progress: path.join(agent, 'progress.txt'),
    decisions: path.join(agent, 'decisions.md'),
    lock: path.join(agent, 'harness.lock.json'),
    capabilities: path.join(state, 'capabilities.json'),
    runState: path.join(state, 'run-state.json'),
    machineLocal: path.join(state, 'machine-local.json'),
    activePids: path.join(state, 'active-pids.json'),
    transitions: path.join(state, 'transitions.log'),
    auditorReport: path.join(state, 'auditor-report.md'),
    orchestratorLock: path.join(state, 'orchestrator.lock'),
    spool: path.join(agent, 'spool'),
    cache: path.join(agent, 'cache'),
    worktrees: path.join(agent, 'worktrees'),
    config: path.join(root, 'harness.config.json'),
  };
}

export function isProjectRoot(dir) {
  return exists(path.join(dir, 'harness.config.json')) && exists(path.join(dir, '.agent', 'project.json'));
}

// Đi ngược từ start lên gốc ổ đĩa; ưu tiên CLAUDE_PROJECT_DIR nếu hợp lệ.
export function findProjectRoot(start = process.cwd(), env = process.env) {
  if (env.CLAUDE_PROJECT_DIR && isProjectRoot(env.CLAUDE_PROJECT_DIR)) return path.resolve(env.CLAUDE_PROJECT_DIR);
  let dir = path.resolve(start);
  for (;;) {
    if (isProjectRoot(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function machineFile(env = process.env, homeDir = os.homedir()) {
  return env.HANESS_MACHINE_FILE || path.join(homeDir, '.haness', 'machine.json');
}

export function loadMachine(env = process.env, homeDir = os.homedir()) {
  const file = machineFile(env, homeDir);
  try {
    return exists(file) ? readJson(file) : null;
  } catch {
    return null;
  }
}

export function isBrain(dir) {
  return Boolean(dir) && exists(path.join(dir, 'VERSION')) && exists(path.join(dir, 'docs', '00-principles.md'));
}

export function resolveBrain({ env = process.env, machine = loadMachine(env) } = {}) {
  for (const candidate of [env.HANESS_HOME, machine?.hanessHome]) {
    if (candidate && isBrain(candidate)) return path.resolve(candidate);
  }
  return null;
}

export function readSentinel(vaultRoot) {
  const file = path.join(vaultRoot, SENTINEL);
  if (!exists(file)) return null;
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return { legacy: true };
  try {
    return JSON.parse(text);
  } catch {
    return { invalid: true };
  }
}

export function defaultScanRoots(platform = process.platform) {
  if (platform === 'win32') {
    return 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`); // harness-allow G12 (scanner ổ đĩa)
  }
  const globs = platform === 'darwin' ? ['/Volumes'] : ['/mnt', '/media', '/run/media']; // harness-allow G12
  const out = [];
  for (const base of globs) {
    for (const lvl1 of safeList(base)) {
      out.push(lvl1);
      if (base !== '/mnt') out.push(...safeList(lvl1)); // harness-allow G12
    }
  }
  return out;
}

function safeList(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

function vaultMatches(root, vaultId) {
  const s = readSentinel(root);
  if (!s || s.invalid) return false;
  if (s.legacy) return !vaultId;
  return s.vaultId === vaultId;
}

function writable(root) {
  try {
    ensureDir(path.join(root, 'agent-memory'));
    fs.accessSync(path.join(root, 'agent-memory'), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

// Thứ tự (docs/10 §2): env → machine.json candidates → cache machine-local → quét sentinel.
export function resolveVault({ vaultId, env = process.env, machine = null, machineLocal = null, scanRoots } = {}) {
  const tries = [];
  if (env.HANESS_VAULT) tries.push({ root: env.HANESS_VAULT, via: 'env' });
  for (const c of machine?.vaults?.[vaultId]?.candidates ?? []) tries.push({ root: c, via: 'machine' });
  if (machineLocal?.lastVaultRoot) tries.push({ root: machineLocal.lastVaultRoot, via: 'cache' });
  for (const t of tries) {
    if (exists(t.root) && vaultMatches(t.root, vaultId) && writable(t.root))
      return { root: path.resolve(t.root), via: t.via };
  }
  for (const root of scanRoots ?? envScanRoots(env) ?? defaultScanRoots()) {
    if (exists(path.join(root, SENTINEL)) && vaultMatches(root, vaultId) && writable(root)) {
      return { root: path.resolve(root), via: 'scan' };
    }
  }
  return null;
}

// HANESS_SCAN_ROOTS (phân tách bằng path.delimiter) thay danh sách quét mặc định — dùng cho test/CI.
export function envScanRoots(env = process.env) {
  if (env.HANESS_SCAN_ROOTS === undefined) return null;
  return env.HANESS_SCAN_ROOTS.split(path.delimiter).filter(Boolean);
}

export function vaultProjectDir(vaultRoot, projectId) {
  return path.join(vaultRoot, 'agent-memory', projectId);
}
