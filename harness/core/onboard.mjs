// Shadow / Advisory Onboarding (ADR-0018): scan stack, CODEOWNERS, git remote and generate non-disruptive config.
import fs from 'node:fs';
import path from 'node:path';
import { exists, readJson, writeJson, walkFiles } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { detectAdapter } from './config.mjs';
import { initProject } from './init.mjs';
import { loadPacks } from './packs-loader.mjs';
import { git, isGitRepo } from './verify/git.mjs';

const VALID_MODES = new Set(['shadow', 'warn', 'enforce']);

function detectCodeowners(root) {
  for (const rel of ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS']) {
    if (exists(path.join(root, rel))) return rel;
  }
  return null;
}

function detectGitHubRemote(root) {
  if (!isGitRepo(root)) return null;
  const res = git(root, ['remote', 'get-url', 'origin'], { allowFail: true });
  if (res.code !== 0) return null;
  const url = res.stdout.trim();
  const match = /(?:github\.com[:/])([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(url);
  if (!match) return null;
  return { driver: 'github', owner: match[1], repo: match[2] };
}

function detectSensitiveSignals(root) {
  const files = walkFiles(root, { skipDirs: ['node_modules', '.git', '.agent', 'dist', 'build', 'coverage'] });
  const hasFinance = files.some((f) => /(billing|payment|invoice|wallet|ledger|refund)/i.test(f));
  const hasAuth = files.some((f) => /(auth|rbac|permission|token|session|oauth)/i.test(f));
  return { fileCount: files.length, hasFinance, hasAuth };
}

function recommendPacks(mode, codeowners, signals) {
  if (mode === 'shadow') return signals.hasFinance ? ['fintech-strict'] : ['startup-fast'];
  if (signals.hasFinance) return ['fintech-strict'];
  if (codeowners || signals.hasAuth) return ['soc2-audit'];
  return mode === 'warn' ? ['startup-fast'] : ['soc2-audit'];
}

export function onboardProject({ brainRoot, root, mode = 'shadow', apply = false, adapter, env = process.env } = {}) {
  if (!VALID_MODES.has(mode)) throw new HarnessError('INVALID_MODE', `Mode phải là shadow|warn|enforce (nhận ${mode})`);
  const detectedAdapter = adapter ?? detectAdapter(brainRoot, root);
  const codeowners = detectCodeowners(root);
  const remote = detectGitHubRemote(root);
  const signals = detectSensitiveSignals(root);
  const recommendedPacks = recommendPacks(mode, codeowners, signals);

  const overridesPath = path.join(root, 'harness.overrides.json');
  const existingOverrides = exists(overridesPath) ? readJson(overridesPath, {}) : {};
  const proposedOverrides = {
    ...existingOverrides,
    enforcement: mode,
    ...(codeowners ? { governance: { ...(existingOverrides.governance ?? {}), codeowners } } : {}),
    ...(remote ? { forge: { ...(existingOverrides.forge ?? {}), ...remote } } : {}),
  };

  let initialized = exists(path.join(root, '.agent', 'project.json'));
  let applied = false;
  if (apply) {
    writeJson(overridesPath, proposedOverrides);
    const packs = loadPacks(brainRoot, recommendedPacks);
    initProject({ brainRoot, root, adapter: initialized ? undefined : detectedAdapter, packs, env, force: true });
    initialized = true;
    applied = true;
  }

  return {
    adapter: detectedAdapter,
    mode,
    codeowners,
    remote,
    signals,
    recommendedPacks,
    overrides: proposedOverrides,
    initialized,
    applied,
    nextSteps: applied
      ? [
          'Run `haness verify --mode full --pretty` to inspect shadow findings and readiness score.',
          'Review `.agent/state/shadow-telemetry.jsonl` and switch `enforcement` to `"enforce"` ' +
            'when readyForEnforce is true.',
        ]
      : [`Re-run \`haness onboard --mode ${mode} --apply\` to initialize starter configuration.`],
  };
}
