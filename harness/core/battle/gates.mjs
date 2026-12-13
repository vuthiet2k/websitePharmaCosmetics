// Run production static checks on isolated source files; never write a candidate over the user's source tree.
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { ensureDir, isInside } from '../util/fsx.mjs';
import { checkFile } from '../rules/index.mjs';
import { checkArchitecture } from '../evidence/architecture.mjs';
import { run as duplicate } from '../verify/gates/duplicate.mjs';

export function battleWorkspace(root) {
  const parent = path.resolve(root, '.agent/state/battle/workspaces');
  ensureDir(parent);
  const workspace = fs.mkdtempSync(path.join(parent, 'case-'));
  return {
    root: workspace,
    close() {
      if (!isInside(parent, workspace) || workspace === parent) throw new Error('Unsafe battle workspace cleanup');
      fs.rmSync(workspace, { recursive: true, force: true });
    },
  };
}

function writeSource(root, file, source) {
  const target = path.resolve(root, file);
  if (!isInside(root, target) || path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) {
    throw new Error('Battle source path must stay in its workspace');
  }
  ensureDir(path.dirname(target));
  fs.writeFileSync(target, source);
}

export async function evaluateBattleSource({ root, file, source, config, files = {} }) {
  for (const [name, text] of Object.entries(files)) writeSource(root, name, text);
  writeSource(root, file, source);
  const timings = {};
  const measure = async (name, action) => {
    const start = performance.now();
    const result = await action();
    timings[name] = performance.now() - start;
    return result;
  };
  const content = await measure('content', () =>
    checkFile({ root, filePath: file, before: '', after: source }, { config, role: 'builder' }),
  );
  const architecture = await measure('architecture', () => checkArchitecture({ root, config, files: [file] }));
  const duplicates = await measure('duplicate', () =>
    duplicate({
      root,
      config: { ...config, sourceRoots: { ...config.sourceRoots, code: [path.posix.dirname(file)] } },
      builderChanged: [{ path: file, deleted: false }],
    }),
  );
  const violations = [...content.violations];
  for (const v of architecture.violations) violations.push({ ...v, code: 'architecture' });
  if (duplicates.status === 'FAIL') violations.push({ code: 'duplicate', message: duplicates.details });
  return {
    violations,
    warnings: content.warnings,
    timings,
    statuses: {
      content: content.violations.length ? 'FAIL' : 'PASS',
      architecture: architecture.status,
      duplicate: duplicates.status,
    },
  };
}
