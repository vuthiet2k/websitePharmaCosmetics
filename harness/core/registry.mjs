// Registry trong vault (docs/02 §3): projectId → { slug, lastKnownRoot, lastSeen, specVersion, machine }.
// Tham khảo, không phải nguồn sự thật. Vault vắng → bỏ qua.
import path from 'node:path';
import { readJson, writeJson, nowIso } from './util/fsx.mjs';
import { withLock } from './util/mutex.mjs';

export function registryFile(vaultRoot) {
  return path.join(vaultRoot, 'agent-memory', 'registry.json');
}

export function readRegistry(vaultRoot) {
  if (!vaultRoot) return { schemaVersion: 1, projects: {} };
  try {
    return readJson(registryFile(vaultRoot), { schemaVersion: 1, projects: {} });
  } catch {
    return { schemaVersion: 1, projects: {} };
  }
}

export function touchRegistry(vaultRoot, { projectId, slug, root, specVersion, machineName, adapter }) {
  if (!vaultRoot) return null;
  const file = registryFile(vaultRoot);
  return withLock(`${file}.lock`, () => {
    const reg = readRegistry(vaultRoot);
    const prev = reg.projects[projectId] ?? {};
    reg.projects[projectId] = {
      ...prev,
      slug,
      lastKnownRoot: root,
      lastSeen: nowIso(),
      specVersion,
      machine: machineName,
      adapter,
      roots: [...new Set([...(prev.roots ?? []), root])].slice(-10),
    };
    writeJson(file, reg);
    return reg.projects[projectId];
  });
}

// Both preflight and relocation publish the same identity and version from the project lock.
export function touchProjectRegistry(vaultRoot, { root, project, machineName, lockFile }) {
  const lock = readJson(lockFile, {});
  return touchRegistry(vaultRoot, {
    projectId: project.projectId,
    slug: project.slug,
    root,
    specVersion: lock.specVersion,
    machineName,
    adapter: project.adapter,
  });
}

const parse = (v) => (v ?? '0.0.0').split('.').map((n) => Number.parseInt(n, 10) || 0);

export function compareVersions(a, b) {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

export function outdated(vaultRoot, brainVersion) {
  const reg = readRegistry(vaultRoot);
  return Object.entries(reg.projects)
    .filter(([, p]) => compareVersions(p.specVersion, brainVersion) < 0)
    .map(([projectId, p]) => ({
      projectId,
      slug: p.slug,
      specVersion: p.specVersion,
      brainVersion,
      major: parse(p.specVersion)[0] < parse(brainVersion)[0],
      lastKnownRoot: p.lastKnownRoot,
    }));
}
