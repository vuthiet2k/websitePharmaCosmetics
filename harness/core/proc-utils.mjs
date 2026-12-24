// Chạy tiến trình có trần thời gian + kill cả cây (docs/11): Windows taskkill /T /F, POSIX kill(-pid).
// Mọi pid đang sống được ghi vào .agent/state/active-pids.json để preflight dọn mồ côi.
import { spawn, spawnSync } from 'node:child_process';
import { readJson, writeJson, exists } from './util/fsx.mjs';

const isWin = process.platform === 'win32';

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

export function killTree(pid, { graceMs = 1500 } = {}) {
  if (!pid || !isAlive(pid)) return false;
  if (isWin) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return true;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      return false;
    }
  }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline && isAlive(pid)) spawnSync('sleep', ['0.1']);
  if (isAlive(pid)) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* đã chết */
      }
    }
  }
  return true;
}

function readPids(file) {
  try {
    return exists(file) ? readJson(file) : { pids: [] };
  } catch {
    return { pids: [] };
  }
}

export function trackPid(file, entry) {
  if (!file) return;
  const data = readPids(file);
  data.pids = data.pids.filter((p) => p.pid !== entry.pid).concat([{ ...entry, startedAt: new Date().toISOString() }]);
  writeJson(file, data);
}

export function untrackPid(file, pid) {
  if (!file || !exists(file)) return;
  const data = readPids(file);
  data.pids = data.pids.filter((p) => p.pid !== pid);
  writeJson(file, data);
}

// Dọn tiến trình mồ côi từ lần chạy trước (preflight). Trả danh sách pid đã kill.
export function killOrphans(file) {
  const data = readPids(file);
  const killed = [];
  for (const entry of data.pids) {
    if (entry.ownerPid && entry.ownerPid === process.pid) continue;
    if (isAlive(entry.pid)) {
      killTree(entry.pid);
      killed.push(entry.pid);
    }
  }
  if (exists(file)) writeJson(file, { pids: [] });
  return killed;
}

/**
 * Chạy lệnh với timeout theo cây tiến trình.
 * @returns {Promise<{code:number|null, stdout:string, stderr:string, timedOut:boolean, durationMs:number}>}
 */
export function runWithTreeTimeout(cmd, args = [], opts = {}) {
  const { cwd, env, timeoutMs = 600000, shell = false, pidFile, input, label } = opts;
  const maxOutputBytes = opts.maxOutputBytes ?? 8 * 1024 * 1024;
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1) throw new TypeError('Invalid output limit');
  if (shell && args.length) {
    throw new TypeError('Shell commands must be supplied as one command string without args');
  }
  const started = Date.now();
  return new Promise((resolve) => {
    let child;
    try {
      const spawnOptions = {
        cwd,
        env: env ?? process.env,
        shell,
        detached: !isWin,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      };
      child = shell ? spawn(cmd, spawnOptions) : spawn(cmd, args, spawnOptions);
    } catch (err) {
      resolve({
        code: null,
        stdout: '',
        stderr: String(err.message),
        timedOut: false,
        durationMs: 0,
        spawnError: err.code,
      });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let outputBytes = 0;
    let outputLimitExceeded = false;
    const abort = () => killTree(child.pid);
    opts.signal?.addEventListener('abort', abort, { once: true });
    if (opts.signal?.aborted) abort();
    let settled = false;
    if (child.pid) trackPid(pidFile, { pid: child.pid, label: label ?? cmd, ownerPid: process.pid });
    child.stdout.on('data', (d) => {
      try {
        opts.onStdout?.(d);
      } catch {
        /* Listener failures must not interrupt process supervision. */
      }
      outputBytes += d.length;
      if (outputBytes <= maxOutputBytes) stdout += d;
      else if (!outputLimitExceeded) {
        outputLimitExceeded = true;
        killTree(child.pid);
      }
    });
    child.stderr.on('data', (d) => {
      try {
        opts.onStderr?.(d);
      } catch {
        /* Listener failures must not interrupt process supervision. */
      }
      outputBytes += d.length;
      if (outputBytes <= maxOutputBytes) stderr += d;
      else if (!outputLimitExceeded) {
        outputLimitExceeded = true;
        killTree(child.pid);
      }
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    const finish = (code, spawnError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', abort);
      if (child.pid) untrackPid(pidFile, child.pid);
      resolve({
        code: outputLimitExceeded ? 1 : code,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - started,
        spawnError,
        outputLimitExceeded,
        aborted: Boolean(opts.signal?.aborted),
      });
    };
    child.on('error', (err) => {
      stderr += String(err.message);
      finish(null, err.code);
    });
    child.on('close', (code) => finish(code));
  });
}

// Lệnh dạng chuỗi trong config (commands.*) chạy qua shell — chỉ dùng cho commands.* (docs/11).
export function runShell(command, opts = {}) {
  return runWithTreeTimeout(command, [], { ...opts, shell: true });
}
