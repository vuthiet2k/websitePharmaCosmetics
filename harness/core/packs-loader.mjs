// Policy pack của tổ chức (ADR-0012): packs/<name>.json = lớp config + `$pack` (requires, adapters, conflicts,
// enforce). Thứ tự lớp: base ⊕ packs ⊕ adapter ⊕ overrides; `enforce` kiểm trên config CUỐI → overrides của dự án
// không hạ được sàn của pack.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, exists } from './util/fsx.mjs';
import { HarnessError } from './util/cli.mjs';
import { projectPaths } from './paths.mjs';
import { compareVersions } from './registry.mjs';

export function loadPacks(brainRoot, names, root) {
  let list = [];
  if (typeof names === 'string')
    list = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  else if (Array.isArray(names)) list = names;
  else if (root) list = readJson(projectPaths(root).project, {}).packs ?? [];
  return list.map((name) => {
    const file = path.join(brainRoot, 'packs', `${name}.json`);
    if (!exists(file)) throw new HarnessError('PACK_UNKNOWN', `Policy pack không tồn tại: ${name}`);
    return { name, data: readJson(file) };
  });
}

export function listPacks(brainRoot) {
  const dir = path.join(brainRoot, 'packs');
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const meta = readJson(path.join(dir, f)).$pack ?? {};
      return { name: path.basename(f, '.json'), version: meta.version, description: meta.description };
    });
}

/** Khoảng SemVer tối giản: các điều kiện `>=x <y =x ^x` cách nhau bởi khoảng trắng (AND). */
export function satisfies(version, range) {
  if (!range || range === '*') return true;
  return range
    .trim()
    .split(/\s+/)
    .every((cond) => {
      const m = /^(>=|<=|>|<|=|\^)?(\d+\.\d+\.\d+)$/.exec(cond);
      if (!m) return false;
      const c = compareVersions(version, m[2]);
      switch (m[1] ?? '=') {
        case '>=':
          return c >= 0;
        case '<=':
          return c <= 0;
        case '>':
          return c > 0;
        case '<':
          return c < 0;
        case '^':
          return c >= 0 && version.split('.')[0] === m[2].split('.')[0];
        default:
          return c === 0;
      }
    });
}

export function getPath(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
}

const subset = (item, pattern) =>
  Object.entries(pattern).every(([k, v]) => JSON.stringify(item?.[k]) === JSON.stringify(v));

export function evalEnforce(config, rule) {
  const v = getPath(config, rule.path);
  switch (rule.op) {
    case '>=':
      return typeof v === 'number' && v >= rule.value;
    case '<=':
      return typeof v === 'number' && v <= rule.value;
    case '==':
      return JSON.stringify(v) === JSON.stringify(rule.value);
    case 'in':
      return rule.value.some((x) => JSON.stringify(x) === JSON.stringify(v));
    case 'includes':
      return Array.isArray(v) && v.some((item) => subset(item, rule.value));
    case 'contains':
      return Array.isArray(v) && v.includes(rule.value);
    case 'excludes':
      return Array.isArray(v) && !v.includes(rule.value);
    case 'notNull':
      return v !== null && v !== undefined;
    default:
      return false;
  }
}

/**
 * @param {{packs:{name:string,data:object}[], adapter?:string, specVersion?:string, config?:object}} input
 * @returns {{ok:boolean, errors:string[], checked:number}}
 */
export function checkPacks({ packs, adapter, specVersion, config }) {
  const errors = [];
  const names = packs.map((p) => p.name);
  let checked = 0;
  for (const { name, data } of packs) {
    const meta = data.$pack ?? {};
    if (meta.name && meta.name !== name) errors.push(`${name}: $pack.name = ${meta.name} không khớp tên file`);
    if (specVersion && !satisfies(specVersion, meta.requires?.spec)) {
      errors.push(`${name}: cần spec ${meta.requires.spec}, brain là ${specVersion}`);
    }
    const allowed = meta.adapters ?? '*';
    if (adapter && allowed !== '*' && !allowed.includes(adapter)) {
      errors.push(`${name}: không hỗ trợ adapter ${adapter} (chỉ ${allowed.join(', ')})`);
    }
    for (const c of meta.conflicts ?? []) if (names.includes(c)) errors.push(`${name}: xung đột với pack ${c}`);
    if (!config) continue;
    for (const rule of meta.enforce ?? []) {
      checked += 1;
      if (!evalEnforce(config, rule)) {
        const got = JSON.stringify(getPath(config, rule.path));
        errors.push(
          `${name}: ${rule.message ?? `${rule.path} ${rule.op} ${JSON.stringify(rule.value)}`} (hiện: ${got})`,
        );
      }
    }
  }
  return { ok: errors.length === 0, errors, checked };
}
