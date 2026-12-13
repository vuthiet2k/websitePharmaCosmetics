// Offline exact-version advisories are resolved against installed lock entries, including transitive packages.
import path from 'node:path';
import { readJson, isInside } from '../util/fsx.mjs';
import { executeCommand } from '../sandbox/execute.mjs';

export async function checkAdvisories(root, policy, config, env) {
  const issues = [];
  if (policy.advisoryFile) {
    const file = path.resolve(root, policy.advisoryFile);
    if (!isInside(root, file)) throw new Error('Advisory file must stay inside the project');
    const advisories = readJson(file);
    if (!Array.isArray(advisories) || advisories.length > 10000) throw new Error('Invalid offline advisory list');
    const lock = readJson(path.join(root, 'package-lock.json'), { packages: {} });
    for (const advisory of advisories) {
      if (
        typeof advisory.id !== 'string' ||
        typeof advisory.package !== 'string' ||
        !Array.isArray(advisory.versions) ||
        !advisory.versions.length
      )
        throw new Error('Advisories require id, package and exact versions');
      for (const [location, entry] of Object.entries(lock.packages ?? {})) {
        const name = entry.name ?? location.split('node_modules/').at(-1);
        if (name === advisory.package && advisory.versions.includes(entry.version))
          issues.push({
            rule: 'dependency-advisory',
            file: 'package-lock.json',
            line: 1,
            advisory: advisory.id,
            package: name,
            version: entry.version,
          });
      }
    }
  }
  if (policy.advisoryHook) {
    const result = await executeCommand(policy.advisoryHook, { root, config, env, timeoutMs: 60000 });
    if (result.code !== 0) issues.push({ rule: 'dependency-hook', file: 'package-lock.json', line: 1 });
  }
  return issues;
}
