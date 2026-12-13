// MCP server qua stdio (JSON-RPC 2.0, mỗi message 1 dòng). `haness mcp` — dùng chung core với hook/CLI.
import readline from 'node:readline';
import { TOOLS, callTool } from './tools.mjs';

export const PROTOCOL_VERSION = '2025-06-18';

/**
 * Xử lý 1 message; trả response object hoặc null (notification).
 * @param {object} msg
 * @param {{root:string, env:object, version:string}} ctx
 */
export async function handleMessage(msg, ctx) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid Request');
  const isNotification = msg.id === undefined;
  try {
    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: msg.params?.protocolVersion ?? PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'haness', version: ctx.version },
          instructions: 'HANESS harness: gọi preflight đầu phiên, discover trước khi sửa, verify trước khi dừng.',
        });
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        const name = msg.params?.name;
        if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name}`);
        try {
          const result = await callTool(name, msg.params?.arguments ?? {}, ctx);
          return reply({
            content: [{ type: 'text', text: JSON.stringify(result) }],
            structuredContent: result,
            isError: false,
          });
        } catch (err) {
          return reply({ content: [{ type: 'text', text: `${err.code ?? 'ERROR'}: ${err.message}` }], isError: true });
        }
      }
      default:
        return isNotification ? null : fail(-32601, `Method not found: ${msg.method}`);
    }
  } catch (err) {
    return fail(-32603, err.message);
  }
}

export function startServer({ root, env = process.env, version, input = process.stdin, output = process.stdout }) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        output.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`,
        );
        return;
      }
      const res = await handleMessage(msg, { root, env, version });
      if (res) output.write(`${JSON.stringify(res)}\n`);
    });
  });
  return new Promise((resolve) => rl.on('close', () => queue.then(resolve)));
}
