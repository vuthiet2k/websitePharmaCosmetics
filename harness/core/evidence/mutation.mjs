// Mutation testing nhẹ dựa trên AST: đột biến toán tử/literal trong file nguồn đã đổi, chạy lệnh test cho từng
// đột biến; test vẫn xanh → đột biến "sống" (test yếu / test giả luôn xanh). Luôn khôi phục file gốc.
import fs from 'node:fs';
import path from 'node:path';
import { executeCommand } from '../sandbox/execute.mjs';
import { syntaxMutants as listMutants } from '../ast/mutants.mjs';
import { classify } from '../error-classifier.mjs';
import { HarnessError, EXIT } from '../util/cli.mjs';

export { syntaxMutants as listMutants } from '../ast/mutants.mjs';

export function applyMutant(code, m) {
  return code.slice(0, m.start) + m.replacement + code.slice(m.end);
}

/** Lấy mẫu đều để giới hạn số đột biến mà vẫn phủ toàn file. */
function sample(list, max) {
  if (list.length <= max) return list;
  const step = list.length / max;
  return Array.from({ length: max }, (_, i) => list[Math.floor(i * step)]);
}

/**
 * @param {{root:string, files:string[], testCmd:string, maxMutants?:number, timeoutMs?:number, env?:object}} opts
 * @returns {Promise<{status:string, total:number, killed:number, score:number|null, survivors:object[]}>}
 */
export async function runMutation(opts) {
  const { root, files, testCmd, maxMutants = 12, timeoutMs = 60000, env = {} } = opts;
  if (!Number.isInteger(maxMutants) || maxMutants < 1 || maxMutants > 128) throw new Error('Invalid mutation budget');
  if (!testCmd)
    return { status: 'SKIP', total: 0, killed: 0, score: null, survivors: [], details: 'commands.test = null' };
  const all = [];
  for (const rel of files) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    const code = fs.readFileSync(abs, 'utf8');
    for (const m of await listMutants(code, rel, env)) all.push({ ...m, file: rel, abs, original: code });
  }
  const chosen = sample(all, maxMutants);
  let killed = 0;
  const survivors = [];
  for (const m of chosen) {
    fs.writeFileSync(m.abs, applyMutant(m.original, m));
    try {
      const r = await executeCommand(testCmd, { root, env, config: opts.config, timeoutMs });
      const failure = classify(`${r.stderr}\n${r.stdout}`, r.code, { timedOut: r.timedOut });
      if (r.spawnError || r.timedOut || (r.code !== 0 && failure.kind === 'ENVIRONMENT')) {
        throw new HarnessError('MUTATION_ENVIRONMENT', `Mutation test environment failed: ${failure.code}`, {
          exit: EXIT.ENV,
        });
      }
      if (r.code !== 0) killed += 1;
      else survivors.push({ file: m.file, line: m.line, mutation: m.desc });
    } finally {
      fs.writeFileSync(m.abs, m.original);
    }
  }
  const total = chosen.length;
  const score = total ? Number((killed / total).toFixed(3)) : null;
  return { status: total ? 'DONE' : 'SKIP', total, killed, score, survivors };
}
