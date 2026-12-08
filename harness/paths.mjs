// paths.mjs — định vị PROJECT_ROOT / BRAIN / VAULT lúc chạy (docs/10 §2). Đường dẫn tuyệt đối chỉ trong bộ nhớ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const toPosix = (p) => String(p).replace(/\\/g, '/');

/** Đường dẫn tương đối dạng `/` từ root; null nếu nằm ngoài root. */
export function relPath(root, file) {
  const rel = toPosix(path.relative(root, path.resolve(root, file)));
  return rel.startsWith('../') || rel === '..' || path.isAbsolute(rel) ? null : rel;
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function findProjectRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    const hasCfg = fs.existsSync(path.join(dir, 'harness.config.json'));
    if (hasCfg && fs.existsSync(path.join(dir, '.agent', 'project.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function machineFile(home = os.homedir()) {
  return path.join(home, '.haness', 'machine.json');
}

/** Chuẩn hoá giá trị ổ đĩa thiếu dấu phân cách ngay sau "X:" (lỗi gõ hay gặp trong machine.json). */
export function normalizeDrivePath(p) {
  return /^[A-Za-z]:[^\\/]/.test(p ?? '') ? `${p.slice(0, 2)}\\${p.slice(2)}` : p;
}

export function resolveBrain({ env = process.env, machine = null } = {}) {
  const ok = (dir) => dir && fs.existsSync(path.join(dir, 'VERSION'))
    && fs.existsSync(path.join(dir, 'docs', '00-principles.md'));
  const candidates = [env.HANESS_HOME, normalizeDrivePath(machine?.hanessHome)];
  return candidates.find(ok) ?? null;
}

/** Vault hợp lệ: sentinel parse được, vaultId khớp, agent-memory ghi được. */
export function checkVaultRoot(root, vaultId) {
  if (!root) return false;
  const sentinel = readJson(path.join(root, '.agent-hdd'));
  if (!sentinel || sentinel.vaultId !== vaultId) return false;
  const mem = path.join(root, 'agent-memory');
  try {
    fs.mkdirSync(mem, { recursive: true });
    fs.accessSync(mem, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function defaultScanRoots(platform = process.platform) {
  if (platform === 'win32') return 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((d) => `${d}:\\`);
  const list = (dir) => {
    try {
      return fs.readdirSync(dir).map((n) => path.join(dir, n));
    } catch {
      return [];
    }
  };
  if (platform === 'darwin') return list('/Volumes');
  return [...list('/mnt'), ...list('/media').flatMap(list), ...list('/run/media').flatMap(list)];
}

/** Thứ tự: env HANESS_VAULT → machine candidates → cache lastVaultRoot → quét. */
export function resolveVault({ project, machine, env = process.env, cache = null, scanRoots } = {}) {
  const vaultId = project?.vaultId;
  if (!vaultId) return { root: null, source: 'none' };
  const steps = [
    ['env', env.HANESS_VAULT ? [env.HANESS_VAULT] : []],
    ['machine', machine?.vaults?.[vaultId]?.candidates ?? []],
    ['cache', cache?.lastVaultRoot ? [cache.lastVaultRoot] : []],
    ['scan', scanRoots ?? defaultScanRoots()]
  ];
  for (const [source, roots] of steps) {
    const hit = roots.find((r) => checkVaultRoot(r, vaultId));
    if (hit) return { root: hit, source };
  }
  return { root: null, source: 'none' };
}

export function projectContext(cwd = process.cwd(), { env = process.env, home = os.homedir() } = {}) {
  const root = findProjectRoot(env.CLAUDE_PROJECT_DIR || cwd);
  if (!root) return { root: null };
  const project = readJson(path.join(root, '.agent', 'project.json'));
  const machine = readJson(machineFile(home));
  const cache = readJson(path.join(root, '.agent', 'state', 'machine-local.json'));
  return { root, project, machine, cache };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = projectContext();
  const vault = ctx.root ? resolveVault({ ...ctx }) : { root: null, source: 'none' };
  const brain = resolveBrain({ machine: ctx.machine });
  const out = { projectRoot: ctx.root, projectId: ctx.project?.projectId ?? null, vault, brain };
  process.stdout.write(JSON.stringify(out, null, process.argv.includes('--pretty') ? 2 : 0) + '\n');
}
