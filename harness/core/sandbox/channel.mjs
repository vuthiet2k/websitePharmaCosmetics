// Two bounded mailboxes over an already-open regular file; no host path is reopened after untrusted execution.
import fs from 'node:fs';
import crypto from 'node:crypto';

const HEADER = 64;
export const SLOT_BYTES = 24 * 1024 * 1024;
export const CHANNEL_BYTES = 2 * (HEADER + SLOT_BYTES);
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

export function openChannel(file, { create = false } = {}) {
  const fd = fs.openSync(file, create ? 'wx+' : 'r+', 0o600);
  if (!fs.fstatSync(fd).isFile()) {
    fs.closeSync(fd);
    throw new Error('Channel must be a regular file');
  }
  if (create) fs.ftruncateSync(fd, CHANNEL_BYTES);
  if (fs.fstatSync(fd).size !== CHANNEL_BYTES) {
    fs.closeSync(fd);
    throw new Error('Invalid channel size');
  }
  let closed = false;
  return {
    write(slot, sequence, value) {
      if (closed) throw new Error('Channel closed');
      const bytes = Buffer.from(JSON.stringify(value));
      if (bytes.length > SLOT_BYTES) throw new Error('Channel frame too large');
      const offset = slot * (HEADER + SLOT_BYTES);
      const header = Buffer.alloc(HEADER);
      header.write('HANESS01');
      header.writeUInt32BE(sequence, 8);
      header.writeUInt32BE(bytes.length, 12);
      crypto.createHash('sha256').update(bytes).digest().copy(header, 16);
      fs.writeSync(fd, Buffer.alloc(HEADER), 0, HEADER, offset);
      fs.writeSync(fd, bytes, 0, bytes.length, offset + HEADER);
      fs.writeSync(fd, header, 0, HEADER, offset);
    },
    read(slot, sequence) {
      if (closed) return null;
      const offset = slot * (HEADER + SLOT_BYTES);
      const header = Buffer.alloc(HEADER);
      if (fs.readSync(fd, header, 0, HEADER, offset) !== HEADER) return null;
      const length = header.readUInt32BE(12);
      if (header.toString('utf8', 0, 8) !== 'HANESS01' || header.readUInt32BE(8) !== sequence) return null;
      if (!length || length > SLOT_BYTES) throw new Error('Invalid channel frame length');
      const bytes = Buffer.alloc(length);
      if (fs.readSync(fd, bytes, 0, length, offset + HEADER) !== length) return null;
      if (!crypto.createHash('sha256').update(bytes).digest().equals(header.subarray(16, 48))) return null;
      return JSON.parse(bytes.toString('utf8'));
    },
    async wait(slot, sequence, { timeoutMs = 120000, signal } = {}) {
      const until = Date.now() + timeoutMs;
      while (!closed && !signal?.aborted && Date.now() < until) {
        const result = this.read(slot, sequence);
        if (result !== null) return result;
        await pause();
      }
      throw new Error('Channel wait ended');
    },
    close() {
      if (!closed) fs.closeSync(fd);
      closed = true;
    },
  };
}
