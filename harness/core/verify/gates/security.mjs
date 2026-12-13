// Security checks fail closed. Reviewed exceptions bind an exact file digest and a specific rule.
import fs from 'node:fs';
import path from 'node:path';
import { hashFile, walkFiles, isInside } from '../../util/fsx.mjs';
import { matchAny } from '../../util/glob.mjs';
import { scanSecrets } from '../../security/secrets.mjs';
import { scanSinks } from '../../security/sinks.mjs';
import { checkAdvisories } from '../../security/advisories.mjs';

export const meta = { name: 'security', defaultEnabled: false, modes: ['fast', 'full'] };

export async function run(ctx) {
  const policy = ctx.config.security ?? {};
  const files = ctx.extra?.securityAll
    ? walkFiles(ctx.root, { skipDirs: ['.git', '.agent', 'node_modules'] })
    : ctx.builderChanged.filter((item) => !item.deleted).map((item) => item.path);
  const issues = [];
  for (const file of files) {
    if (matchAny(file, policy.exclude ?? ['tests/**', '**/*.test.*', '**/*.spec.*'])) continue;
    const full = path.resolve(ctx.root, file);
    if (!isInside(ctx.root, full) || !fs.existsSync(full)) continue;
    if (fs.lstatSync(full).isSymbolicLink()) {
      issues.push({ file, rule: 'security-symlink', line: 1 });
      continue;
    }
    if (fs.statSync(full).size > (policy.maxFileBytes ?? 2 * 1024 * 1024)) {
      issues.push({ file, rule: 'security-file-budget', line: 1 });
      continue;
    }
    const buffer = fs.readFileSync(full);
    if (buffer.includes(0)) continue;
    const text = buffer.toString('utf8');
    const findings = [...scanSecrets(text), ...(await scanSinks(text, file, ctx.env))];
    const digest = hashFile(full);
    for (const issue of findings) {
      const waived = policy.waivers?.some(
        (w) =>
          w.file === file &&
          w.rule === issue.rule &&
          w.digest === digest &&
          typeof w.reason === 'string' &&
          w.reason.trim().length >= 20,
      );
      if (!waived) issues.push({ file, ...issue });
    }
  }
  issues.push(...(await checkAdvisories(ctx.root, policy, ctx.config, ctx.env)));
  return {
    status: issues.length ? 'FAIL' : 'PASS',
    details: `${files.length} files; ${issues.length} security findings`,
    findings: issues,
    tail: issues.map((i) => `${i.file}:${i.line} [${i.rule}]${i.advisory ? ` ${i.advisory}` : ''}`).join('\n'),
  };
}
