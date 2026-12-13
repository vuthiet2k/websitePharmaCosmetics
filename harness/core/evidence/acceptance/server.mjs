// Tiến trình nền cho acceptance (startCmd/previewCmd): khởi động, chờ URL sẵn sàng, dừng cả cây tiến trình.
import { spawn } from 'node:child_process';
import { killTree, trackPid, untrackPid } from '../../proc-utils.mjs';
import { projectPaths } from '../../paths.mjs';

const isWin = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function startBackground(command, { cwd, env, label }) {
  const child = spawn(command, { cwd, env, shell: true, detached: !isWin, windowsHide: true, stdio: 'pipe' });
  let output = '';
  const keep = (d) => {
    output = (output + d).slice(-8000);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  let exited = null;
  child.on('exit', (code) => {
    exited = code ?? -1;
  });
  const pidFile = projectPaths(cwd).activePids;
  trackPid(pidFile, { pid: child.pid, label: label ?? command });
  return {
    pid: child.pid,
    output: () => output,
    exited: () => exited,
    stop() {
      killTree(child.pid);
      untrackPid(pidFile, child.pid);
    },
  };
}

/** Chờ GET url trả mã < 500 (hoặc tiến trình chết / hết giờ). */
export async function waitForUrl(url, { timeoutMs = 30000, proc } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    if (proc?.exited() !== null && proc?.exited() !== undefined) {
      return { ok: false, detail: `tiến trình thoát sớm (${proc.exited()}): ${proc.output().slice(-600)}` };
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.status < 500) return { ok: true, status: res.status };
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = err.cause?.code ?? err.message;
    }
    await sleep(150);
  }
  return { ok: false, detail: `không sẵn sàng sau ${timeoutMs}ms (${last})` };
}
