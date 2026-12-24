// Render dự án từ brain theo MANIFEST (docs/09 §1, §5-4): managed / sections / seed / generated + vendor core.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, readText, writeText, writeJson, exists, hashFile, walkFiles } from './util/fsx.mjs';
import { renderConfig, OVERRIDES_FILE } from './config.mjs';
import { replaceSections, sectionHashes, readLock, extractSection } from './lock.mjs';

export function placeholderValues({ specVersion, project, config }) {
  // Self-host (ADR-0013): brain là chính dự án → core chạy tại chỗ, không có bản vendor harness/.
  const bin = project.selfHosted ? 'bin/haness.mjs' : 'harness/bin/haness.mjs';
  const byLimit = {};
  for (const [ext, v] of Object.entries(config.limits?.lineLimits ?? {})) {
    if (ext !== 'default' && (config.fileTypes?.sourceExt ?? []).includes(ext)) (byLimit[v] ||= []).push(ext);
  }
  const limits = Object.entries(byLimit)
    .map(([v, exts]) => `${exts.join('/')} ${v}`)
    .join(' · ');
  return {
    '{{SPEC_VERSION}}': specVersion,
    '{{PROJECT_SLUG}}': project.slug,
    '{{PROJECT_ID}}': project.projectId,
    '{{VAULT_ID}}': project.vaultId ?? '',
    '{{ADAPTER}}': project.adapter,
    '{{CREATED_AT}}': project.createdAt,
    '{{LINE_LIMITS}}': limits || `default ${config.limits?.lineLimits?.default}`,
    '{{MAX_LINE_LENGTH}}': String(config.limits?.maxLineLength),
    '{{MIN_FILE_LINES}}': String(config.limits?.minFileLines),
    '{{HANESS_BIN}}': bin,
    '{{CMD_VERIFY}}': `node ${bin} verify --mode full`,
    '{{CMD_DISCOVER}}': `node ${bin} discover --task`,
    '{{CMD_MEMORY}}': `node ${bin} memory search`,
  };
}

export function fill(text, values) {
  return Object.entries(values).reduce((t, [k, v]) => t.split(k).join(v ?? ''), text);
}

// harness-allow G11 — Thin Kernel excludes Control Plane directories and CLI command wrappers
const CONTROL_PLANE_DIRS = new Set([
  'ui',
  'server',
  'fleet',
  'battle',
  'bench',
  'compliance',
  'forge',
  'healing',
  'learn',
  'spec-compiler',
]);
const KERNEL_ORCHESTRATOR = new Set([
  'orchestrator/preflight.mjs',
  'orchestrator/telemetry.mjs',
  'orchestrator/worktree.mjs',
  'orchestrator/worktree-files.mjs',
  'orchestrator/integration-worktree.mjs',
  'orchestrator/active-registry.mjs',
  'orchestrator/tracked-state.mjs',
]);
const CONTROL_PLANE_CLI = new Set([
  'cli/commands-battle.mjs',
  'cli/commands-brain.mjs',
  'cli/commands-ci.mjs',
  'cli/commands-enterprise.mjs',
  'cli/commands-fleet.mjs',
  'cli/commands-forge.mjs',
  'cli/commands-heal.mjs',
  'cli/commands-orchestrator.mjs',
  'cli/commands-spec.mjs',
]);

export function isControlPlaneCoreFile(rel) {
  const norm = rel.replace(/\\/g, '/');
  const top = norm.split('/')[0];
  if (CONTROL_PLANE_DIRS.has(top)) return true;
  if (top === 'orchestrator') return !KERNEL_ORCHESTRATOR.has(norm);
  return CONTROL_PLANE_CLI.has(norm);
}

function pruneEmptyDirs(dir) {
  if (!exists(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) pruneEmptyDirs(path.join(dir, entry.name));
  }
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

// Danh sách file vendor của Thin Kernel (managed): core/** (trừ control plane), bin/haness.mjs, schemas, base config.
export function vendorList(brainRoot) {
  const out = walkFiles(path.join(brainRoot, 'core'))
    .filter((f) => !isControlPlaneCoreFile(f))
    .map((f) => ({ src: `core/${f}`, target: `harness/core/${f}` }));
  out.push({ src: 'bin/haness.mjs', target: 'harness/bin/haness.mjs' });
  for (const f of walkFiles(path.join(brainRoot, 'spec', 'schemas'))) {
    out.push({ src: `spec/schemas/${f}`, target: `harness/spec/schemas/${f}` });
  }
  out.push({ src: 'templates/harness.config.base.json', target: 'harness/templates/harness.config.base.json' });
  return out;
}

/**
 * @param {{brainRoot:string, root:string, project:object, specVersion:string, packs?:object[],
 *   force?:boolean, vendor?:boolean}} opts
 * @returns {{written:string[], skipped:string[], conflicts:Array<{file:string, reason:string}>, lockFiles:object}}
 */
export function renderProject(opts) {
  const { brainRoot, root, project, specVersion } = opts;
  const manifest = readJson(path.join(brainRoot, 'templates/MANIFEST.json'));
  const prevLock = readLock(root) ?? { files: {} };
  const overrides = readJson(path.join(root, OVERRIDES_FILE), {});
  const config = renderConfig({ brainRoot, adapter: project.adapter, overrides, packs: opts.packs ?? [], specVersion });
  const values = placeholderValues({ specVersion, project, config });
  const res = { written: [], skipped: [], conflicts: [], lockFiles: {} };
  const managedWrite = (target, content) => {
    const abs = path.join(root, target);
    const prev = prevLock.files[target];
    if (exists(abs) && prev?.hash && hashFile(abs) !== prev.hash && !opts.force) {
      res.conflicts.push({ file: target, reason: 'managed bị sửa tay (hash lệch lock)' });
      res.lockFiles[target] = prev;
      return;
    }
    if (exists(abs) && !prev && !opts.force && readText(abs) !== content) {
      res.conflicts.push({ file: target, reason: 'file đã tồn tại, không có trong lock' });
      return;
    }
    writeText(abs, content);
    res.written.push(target);
    res.lockFiles[target] = { mode: 'managed', hash: hashFile(abs) };
  };
  for (const entry of manifest.files) {
    if (!entry.source) continue;
    const abs = path.join(root, entry.target);
    const raw = readText(path.join(brainRoot, 'templates', entry.source));
    if (entry.mode === 'generated' && entry.target === 'harness.config.json') {
      writeJson(abs, config);
      res.written.push(entry.target);
      res.lockFiles[entry.target] = { mode: 'generated', hash: hashFile(abs) };
    } else if (entry.mode === 'generated') {
      writeText(abs, fill(raw, values));
      res.written.push(entry.target);
      res.lockFiles[entry.target] = { mode: 'generated', hash: hashFile(abs) };
    } else if (entry.mode === 'seed') {
      if (!exists(abs)) {
        writeText(abs, fill(raw, values));
        res.written.push(entry.target);
      } else res.skipped.push(entry.target);
      res.lockFiles[entry.target] = { mode: 'seed' };
    } else if (entry.mode === 'sections') {
      const rendered = fill(raw, values);
      if (!exists(abs)) writeText(abs, rendered);
      else {
        const current = readText(abs);
        let r = replaceSections(current, rendered, entry.sections);
        // Lần đầu nhận file có sẵn (chưa trong lock, chưa có marker nào): nối vùng harness vào cuối, giữ nội dung cũ.
        if (!r.text && !prevLock.files[entry.target] && r.missing.length === entry.sections.length) {
          const regions = entry.sections.map((id) => extractSection(rendered, id)).join('\n\n');
          r = { text: `${current.replace(/\s*$/, '')}\n\n${regions}\n` };
        }
        if (!r.text) {
          res.conflicts.push({ file: entry.target, reason: `mất marker: ${r.missing.join(', ')}` });
          continue;
        }
        writeText(abs, r.text);
      }
      res.written.push(entry.target);
      res.lockFiles[entry.target] = { mode: 'sections', sections: sectionHashes(readText(abs), entry.sections) };
    } else if (entry.mode === 'managed') {
      managedWrite(entry.target, fill(raw, values));
    }
  }
  if (opts.vendor !== false && path.resolve(root) !== path.resolve(brainRoot)) {
    for (const v of vendorList(brainRoot)) managedWrite(v.target, readText(path.join(brainRoot, v.src)));
    const staleList = Object.keys(prevLock.files).filter((f) => f.startsWith('harness/') && !res.lockFiles[f]);
    for (const stale of staleList) {
      fs.rmSync(path.join(root, stale), { force: true });
      res.written.push(`${stale} (xoá)`);
    }
    if (staleList.length) pruneEmptyDirs(path.join(root, 'harness'));
  }
  const keep = path.join(root, 'tests/protected/.gitkeep');
  if (!exists(keep)) writeText(keep, '');
  res.lockFiles['tests/protected/.gitkeep'] = { mode: 'seed' };
  return { ...res, config };
}
