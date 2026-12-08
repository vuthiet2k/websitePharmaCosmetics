// preflight.mjs — kiểm tra môi trường trước phiên (docs/11 §1). Exit 0 READY, 3 ENVIRONMENT_BLOCKED.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';
import { projectContext, resolveVault, resolveBrain } from './paths.mjs';
import { listPids, isAlive } from './proc-utils.mjs';

export function checkNode(min, version = process.versions.node) {
  const major = Number(version.split('.')[0]);
  return { name: 'node', ok: major >= min, detail: `v${version} (cần ≥ ${min})` };
}

export function checkDisk(dir, minMb, statfs = fs.statfsSync) {
  try {
    const s = statfs(dir);
    const freeMb = Math.floor((s.bavail * s.bsize) / 1048576);
    return { name: 'disk', ok: freeMb >= minMb, detail: `${freeMb} MB trống (cần ≥ ${minMb})` };
  } catch (err) {
    return { name: 'disk', ok: true, detail: `không đo được: ${err.code}` };
  }
}

export function checkPort(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve({ name: `port:${port}`, ok: false, detail: 'đang bị chiếm' }));
    srv.once('listening', () => srv.close(() => resolve({ name: `port:${port}`, ok: true, detail: 'trống' })));
    srv.listen(port, '127.0.0.1');
  });
}

export function checkFiles(root) {
  const need = ['.agent/project.json', '.agent/feature_list.json', 'harness.config.json', 'node_modules'];
  const missing = need.filter((f) => !fs.existsSync(path.join(root, f)));
  return { name: 'files', ok: missing.length === 0, detail: missing.length ? `thiếu: ${missing.join(', ')}` : 'đủ' };
}

export function checkOrphans(root, alive = isAlive) {
  const live = listPids(root).filter((p) => alive(p.pid));
  return { name: 'orphans', ok: live.length === 0, warn: true, detail: `${live.length} tiến trình mồ côi` };
}

export async function runPreflight(cwd = process.cwd()) {
  const ctx = projectContext(cwd);
  if (!ctx.root) return { status: 'ENVIRONMENT_BLOCKED', checks: [{ name: 'root', ok: false, detail: 'chưa init' }] };
  const cfg = loadConfig(ctx.root);
  const vault = resolveVault(ctx);
  const checks = [
    checkNode(cfg.runtime.nodeMin),
    checkDisk(ctx.root, cfg.minFreeDiskMb),
    checkFiles(ctx.root),
    checkOrphans(ctx.root),
    { name: 'vault', ok: Boolean(vault.root) || !cfg.vault.required, warn: !vault.root,
      detail: vault.root ? `qua ${vault.source}` : 'không thấy — ghi spool' },
    { name: 'brain', ok: true, warn: !resolveBrain({ machine: ctx.machine }), detail: 'tuỳ chọn' },
    ...(await Promise.all((cfg.checkPorts ?? []).map(checkPort)))
  ];
  const blocked = checks.some((c) => !c.ok && !c.warn);
  return { status: blocked ? 'ENVIRONMENT_BLOCKED' : 'READY', checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await runPreflight();
  process.stdout.write(JSON.stringify(res, null, process.argv.includes('--pretty') ? 2 : 0) + '\n');
  process.exitCode = res.status === 'READY' ? 0 : 3;
}
