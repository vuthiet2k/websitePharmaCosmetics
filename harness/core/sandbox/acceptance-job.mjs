// Trusted container entry point. Project services and their HTTP checks run within the same network namespace.
import { runAcceptance } from '../evidence/acceptance/runtime.mjs';

const chunks = [];
let size = 0;
for await (const chunk of process.stdin) {
  size += chunk.length;
  if (size > 1024 * 1024) throw new Error('Acceptance config too large');
  chunks.push(chunk);
}
const config = JSON.parse(Buffer.concat(chunks).toString('utf8'));
if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid acceptance config');
if (!config.acceptance || typeof config.acceptance.adapter !== 'string') {
  throw new Error('Acceptance adapter is required');
}
const report = await runAcceptance({ root: process.cwd(), config, env: process.env });
console.log(`HANESS_ACCEPTANCE:${JSON.stringify(report)}`);
