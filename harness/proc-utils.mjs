// proc-utils.mjs — chạy lệnh có timeout và kill cả cây tiến trình (docs/11). Ghi active-pids.json để dọn mồ côi.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PID_FILE = path.join('.agent', 'state', 'active-pids.json');

function readPids(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, PID_FILE), 'utf8'));
  } catch {
    return [];
  }
}

function writePids(root, list) {
  const file = path.join(root, PID_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (list.length === 0) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n');
}

export function registerPid(root, pid, label) {
  if (!root || !pid) return;
  writePids(root, [...readPids(root).filter((p) => p.pid !== pid), { pid, label, at: new Date().toISOString() }]);
}

export function unregisterPid(root, pid) {
  if (!root || !pid) return;
  writePids(root, readPids(root).filter((p) => p.pid !== pid));
}

export function listPids(root) {
  return readPids(root);
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** Windows: taskkill /T /F; POSIX: kill process group (-pid). */
export function killTree(pid, { platform = process.platform, runSync = spawnSync } = {}) {
  if (!pid) return false;
  if (platform === 'win32') {
    const res = runSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    return res.status === 0;
  }
  try {
    process.kill(-pid, 'SIGKILL');
    return true;
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
      return true;
    } catch {
      return false;
    }
  }
}

/** Chạy lệnh; quá timeoutMs thì kill cả cây. shell:true chỉ dùng cho commands.* trong config. */
export function runWithTreeTimeout(cmd, args = [], opts = {}) {
  const { cwd = process.cwd(), timeoutMs = 600000, shell = false, env = process.env, root = null } = opts;
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd, env, shell, windowsHide: true, detached: process.platform !== 'win32'
    });
    registerPid(root, child.pid, [cmd, ...args].join(' ').slice(0, 120));
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    const done = (code) => {
      clearTimeout(timer);
      unregisterPid(root, child.pid);
      resolve({ code: timedOut ? null : code, stdout, stderr, timedOut });
    };
    child.on('error', (err) => {
      stderr += String(err.message);
      done(127);
    });
    child.on('close', done);
  });
}
