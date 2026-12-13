// Host broker for the only worktree bind mount. Supports buffered and lock-step SSE streaming over the mailbox.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sandboxDirectory } from './env.mjs';
import { openChannel } from './channel.mjs';

export function createProxyChannel(root, proxy) {
  const relative = `.agent/state/sandbox/proxy-${crypto.randomUUID()}`;
  const directory = sandboxDirectory(root, relative);
  for (const name of ['channel.mjs', 'proxy-bridge.mjs']) {
    const source = fileURLToPath(new URL(name, import.meta.url));
    fs.copyFileSync(source, path.join(directory, name), fs.constants.COPYFILE_EXCL);
  }
  const channel = openChannel(path.join(directory, 'mailbox'), { create: true });
  const controller = new AbortController();
  const pending = (async () => {
    let seq = 0;
    while (seq < 1000000 && !controller.signal.aborted) {
      seq += 1;
      const request = await channel.wait(0, seq, { signal: controller.signal, timeoutMs: 3600000 });
      const body = Buffer.from(request.body ?? '', 'base64');
      const streamAbort = new AbortController();
      let isStreaming = false;
      const onHostAbort = () => streamAbort.abort();
      controller.signal.addEventListener('abort', onHostAbort, { once: true });
      const sendStreamFrame = async (frame) => {
        seq += 1;
        const ack = await channel.wait(0, seq, { signal: controller.signal, timeoutMs: 60000 });
        if (ack?.type === 'stream-cancel') {
          streamAbort.abort();
          throw new Error('EGRESS_STREAM_CANCELLED');
        }
        channel.write(1, seq, frame);
      };
      try {
        const response = await proxy.dispatch({
          ...request,
          body,
          signal: streamAbort.signal,
          onHead: request.streamSupported
            ? async ({ status, headers }) => {
                isStreaming = true;
                channel.write(1, seq, { type: 'stream-head', status, headers });
              }
            : undefined,
          onChunk: request.streamSupported
            ? async (chunk) => {
                await sendStreamFrame({ type: 'stream-chunk', chunk: chunk.toString('base64') });
              }
            : undefined,
        });
        if (isStreaming) {
          if (response.streamed) await sendStreamFrame({ type: 'stream-end' });
          else await sendStreamFrame({ type: 'stream-error', error: response.error ?? 'STREAM_FAILED' });
        } else {
          channel.write(1, seq, { ...response, body: response.body.toString('base64') });
        }
      } catch (err) {
        if (isStreaming && !controller.signal.aborted && !streamAbort.signal.aborted) {
          await sendStreamFrame({ type: 'stream-error', error: err.message }).catch(() => {});
        } else if (!isStreaming) {
          throw err;
        }
      } finally {
        controller.signal.removeEventListener('abort', onHostAbort);
      }
    }
  })();
  let failure = null;
  pending.catch((error) => {
    if (!controller.signal.aborted) failure = error;
  });
  return {
    relative,
    get failure() {
      return failure;
    },
    async close() {
      controller.abort();
      await pending.catch(() => {});
      channel.close();
    },
  };
}
