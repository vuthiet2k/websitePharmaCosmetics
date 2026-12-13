// Ảnh chụp một dự án trong fleet: danh tính, spec, drift, task, git, Agent-Readiness Score.
import path from 'node:path';
import { readJson, readText, exists } from '../util/fsx.mjs';
import { projectPaths, loadMachine } from '../paths.mjs';
import { readRegistry, compareVersions } from '../registry.mjs';
import { loadFeatureList } from '../state.mjs';
import { diffLock } from '../lock.mjs';
import { git, isGitRepo } from '../verify/git.mjs';
import { scoreRepo } from '../score/index.mjs';

export function brainVersionOf(brainRoot) {
  return readText(path.join(brainRoot, 'VERSION'), '0.0.0').trim();
}

/** Vault có registry: HANESS_VAULT, ứng viên trong machine.json, vault của dự án hiện tại (khử trùng). */
export function fleetVaults({ env = process.env, extra = [] } = {}) {
  const out = [];
  if (env.HANESS_VAULT) out.push(env.HANESS_VAULT);
  for (const v of Object.values(loadMachine(env)?.vaults ?? {})) out.push(...(v.candidates ?? []));
  out.push(...extra.filter(Boolean));
  return [...new Set(out.map((d) => path.resolve(d)))].filter((d) => exists(path.join(d, '.agent-hdd')));
}

/** Dự án trong registry: gốc hiện tại = lastKnownRoot (nếu projectId khớp) hoặc gốc cũ còn khớp. */
export function fleetProjects(vaults) {
  const seen = new Map();
  for (const v of vaults) {
    for (const [projectId, p] of Object.entries(readRegistry(v).projects)) {
      if (seen.has(projectId)) continue;
      const roots = [p.lastKnownRoot, ...[...(p.roots ?? [])].reverse()].filter(Boolean);
      const root = roots.find((r) => readJson(projectPaths(r).project, null)?.projectId === projectId) ?? null;
      seen.set(projectId, { projectId, slug: p.slug, registered: p, root, vault: v });
    }
  }
  return [...seen.values()].sort((a, b) => (a.slug ?? '').localeCompare(b.slug ?? ''));
}

export function snapshot(entry, { brainRoot, env } = {}) {
  const brainVersion = brainVersionOf(brainRoot);
  if (!entry.root) {
    return { ...pick(entry), reachable: false, specVersion: entry.registered?.specVersion ?? null, brainVersion };
  }
  const p = projectPaths(entry.root);
  const lock = readJson(p.lock, null);
  const specVersion = lock?.specVersion ?? null;
  const tasks = loadFeatureList(entry.root).tasks;
  const counts = {};
  for (const t of tasks) counts[t.status] = (counts[t.status] ?? 0) + 1;
  const gitInfo = isGitRepo(entry.root)
    ? {
        branch: git(entry.root, ['branch', '--show-current'], { allowFail: true }).stdout.trim(),
        clean: !git(entry.root, ['status', '--porcelain'], { allowFail: true }).stdout.trim(),
      }
    : null;
  const readiness = scoreRepo(entry.root, { env });
  return {
    ...pick(entry),
    reachable: true,
    root: entry.root,
    adapter: readJson(p.project, {}).adapter,
    packs: readJson(p.project, {}).packs ?? [],
    specVersion,
    brainVersion,
    drift: {
      outdated: compareVersions(specVersion, brainVersion) < 0,
      major: Number(specVersion?.split('.')[0]) < Number(brainVersion.split('.')[0]),
      lockDrift: lock ? diffLock(entry.root, lock).length : null,
    },
    tasks: {
      total: tasks.length,
      byStatus: counts,
      awaiting: tasks.filter((t) => t.status === 'AWAITING_HUMAN_APPROVAL').map((t) => t.id),
    },
    git: gitInfo,
    readiness: { score: readiness.score, grade: readiness.grade },
  };
}

function pick(e) {
  return { projectId: e.projectId, slug: e.slug, lastSeen: e.registered?.lastSeen ?? null };
}
