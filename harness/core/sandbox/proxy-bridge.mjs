// Executed inside the container before the agent: loopback HTTP to the bounded host mailbox, with SSE streaming.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { openChannel } from './channel.mjs';

export async function runBridge({ directory, command, args, env = process.env }) {
  const channel = openChannel(path.join(directory, 'mailbox'));
  let sequence = 0;
  let queue = Promise.resolve();
  const server = http.createServer(async (request, response) => {
    let clientClosed = false;
    response.on('close', () => {
      if (!response.writableEnded) clientClosed = true;
    });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) throw new Error('Request too large');
        chunks.push(chunk);
      }
      const exchange = queue.then(async () => {
        sequence += 1;
        channel.write(0, sequence, {
          url: request.url,
          method: request.method,
          headers: { ...request.headers, 'x-haness-token': env.HANESS_PROXY_TOKEN },
          body: Buffer.concat(chunks).toString('base64'),
          streamSupported: true,
        });
        const first = await channel.wait(1, sequence);
        if (first.type !== 'stream-head') {
          const body = Buffer.from(first.body, 'base64');
          response.writeHead(first.status, { ...first.headers, 'content-length': body.length });
          response.end(body);
          return;
        }
        const headers = { ...first.headers };
        delete headers['content-length'];
        delete headers['transfer-encoding'];
        response.writeHead(first.status, headers);
        while (true) {
          sequence += 1;
          if (clientClosed) {
            channel.write(0, sequence, { type: 'stream-cancel' });
            break;
          }
          channel.write(0, sequence, { type: 'stream-ack' });
          const frame = await channel.wait(1, sequence);
          if (frame.type === 'stream-chunk') {
            if (!response.destroyed) response.write(Buffer.from(frame.chunk, 'base64'));
          } else if (frame.type === 'stream-end') {
            if (!response.writableEnded) response.end();
            break;
          } else {
            response.destroy();
            break;
          }
        }
      });
      queue = exchange.catch(() => {});
      await exchange;
    } catch {
      if (!response.headersSent) {
        response.writeHead(503);
        response.end('Sandbox proxy unavailable');
      } else {
        response.destroy();
      }
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const childEnv = {
    ...env,
    HANESS_PROXY_URL: base,
    ANTHROPIC_BASE_URL: base,
    ANTHROPIC_API_KEY: env.HANESS_PROXY_TOKEN,
    OPENAI_BASE_URL: `${base}/v1`,
    OPENAI_API_KEY: env.HANESS_PROXY_TOKEN,
  };
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(command, args, { env: childEnv, stdio: 'inherit' });
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    channel.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = path.dirname(fileURLToPath(import.meta.url));
  process.exitCode = await runBridge({ directory, command: process.argv[2], args: process.argv.slice(3) });
}
