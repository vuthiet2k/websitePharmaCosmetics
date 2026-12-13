// Khoá liên tiến trình bằng file tạo độc quyền (O_EXCL). Khoá của pid đã chết được thu hồi.
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from './fsx.mjs';

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function acquire(file, { timeoutMs = 10000, owner = 'harness' } = {}) {
  ensureDir(path.dirname(file));
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, owner, at: new Date().toISOString() }), { flag: 'wx' });
      return () => {
        try {
          fs.unlinkSync(file);
        } catch {
          /* đã giải phóng */
        }
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let holder = null;
      try {
        holder = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        holder = null;
      }
      if (!holder || !pidAlive(holder.pid) || holder.pid === process.pid) {
        try {
          fs.unlinkSync(file);
        } catch {
          /* tiến trình khác vừa thu hồi */
        }
        continue;
      }
      if (Date.now() > deadline) {
        const e = new Error(`Khoá đang bị giữ bởi pid ${holder.pid} (${holder.owner})`);
        e.code = 'LOCKED';
        throw e;
      }
      sleepSync(25);
    }
  }
}

export function withLock(file, fn, opts) {
  const release = acquire(file, opts);
  try {
    return fn();
  } finally {
    release();
  }
}
