// Cấu hình phân lớp (docs/07): base ⊕ [packs] ⊕ adapter ⊕ overrides = harness.config.json.
// "+key" nối mảng có khử trùng; {"$unset": true} xoá key; null là giá trị "tắt" được giữ lại.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, exists } from './util/fsx.mjs';
import { HarnessError, EXIT } from './util/cli.mjs';
import { checkPacks } from './packs-loader.mjs';

export const CONFIG_FILE = 'harness.config.json';
export const OVERRIDES_FILE = 'harness.overrides.json';
const HERE = path.dirname(fileURLToPath(import.meta.url));

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isUnset = (v) => isPlainObject(v) && v.$unset === true && Object.keys(v).length === 1;

function dedupe(list) {
  const seen = new Set();
  return list.filter((item) => {
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function mergeLayers(lower, upper) {
  if (!isPlainObject(upper)) return upper;
  const out = isPlainObject(lower) ? { ...lower } : {};
  for (const [rawKey, value] of Object.entries(upper)) {
    if (rawKey.startsWith('$')) continue;
    const append = rawKey.startsWith('+');
    const key = append ? rawKey.slice(1) : rawKey;
    if (isUnset(value)) {
      delete out[key];
      continue;
    }
    if (append) {
      if (!Array.isArray(value)) throw new HarnessError('CONFIG_INVALID', `"${rawKey}" phải là mảng`);
      out[key] = dedupe([...(Array.isArray(out[key]) ? out[key] : []), ...value]);
    } else if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = mergeLayers(out[key], value);
    } else if (isPlainObject(value)) {
      out[key] = mergeLayers({}, value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function stripMeta(obj) {
  if (!isPlainObject(obj)) return obj;
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !k.startsWith('$')));
}

// Preserve unsupported historical fields as notes; shell permissions are never inferred from them.
export function normalizeConfigLayer(layer) {
  const out = { ...layer };
  const notes = [];
  for (const key of ['$why', 'bashAllow']) {
    if (!Object.hasOwn(out, key)) continue;
    notes.push(`${key} (inactive): ${JSON.stringify(out[key])}`);
    delete out[key];
  }
  if (notes.length) out.$comment = [out.$comment, ...notes].filter(Boolean).join('\n');
  return out;
}

export function locateBaseConfig() {
  const candidates = [path.resolve(HERE, '../templates/harness.config.base.json')];
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found)
    throw new HarnessError('BASE_CONFIG_MISSING', 'Không tìm thấy harness.config.base.json', { exit: EXIT.INTERNAL });
  return found;
}

export function loadBaseConfig() {
  return stripMeta(readJson(locateBaseConfig()));
}

// Đọc config của dự án; thiếu file → mặc định base (docs/06: "thiếu file → default").
export function loadConfig(projectRoot) {
  const base = loadBaseConfig();
  const file = path.join(projectRoot, CONFIG_FILE);
  if (!exists(file)) return { ...base, $source: 'default' };
  const generated = normalizeConfigLayer(readJson(file));
  return { ...mergeLayers(base, generated), $source: CONFIG_FILE };
}

export function listAdapters(brainRoot) {
  const dir = path.join(brainRoot, 'adapters');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(dir, f)))
    .sort((a, b) => (b.$adapter?.priority ?? 0) - (a.$adapter?.priority ?? 0));
}

// Detect adapter (adapters/README.md): priority giảm dần, anyFile ∧ deps ∧ ¬notDeps.
export function detectAdapter(brainRoot, projectRoot) {
  for (const adapter of listAdapters(brainRoot)) {
    if (matchesDetect(adapter.$adapter?.detect, projectRoot)) return adapter.$adapter.name;
  }
  return 'generic';
}

/** Một khối `detect` có khớp thư mục dự án không (anyFile ∧ deps ∧ ¬notDeps; deps đọc từ package.json). */
export function matchesDetect(detect = {}, projectRoot) {
  const pkgPath = path.join(projectRoot, 'package.json');
  const pkg = exists(pkgPath) ? readJson(pkgPath) : {};
  const deps = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
  const anyFile = !detect.anyFile?.length || detect.anyFile.some((f) => exists(path.join(projectRoot, f)));
  const allDeps = (detect.deps ?? []).every((x) => deps.has(x));
  const noneBad = !(detect.notDeps ?? []).some((x) => deps.has(x));
  return anyFile && allDeps && noneBad;
}

export function renderConfig({ brainRoot, adapter, overrides = {}, packs = [], specVersion, enforce = true }) {
  const base = readJson(path.join(brainRoot, 'templates/harness.config.base.json'));
  const adapterFile = path.join(brainRoot, 'adapters', `${adapter}.json`);
  if (!exists(adapterFile)) throw new HarnessError('ADAPTER_UNKNOWN', `Adapter không tồn tại: ${adapter}`);
  let merged = stripMeta(base);
  const sources = ['templates/harness.config.base.json'];
  for (const pack of packs) {
    merged = mergeLayers(merged, pack.data);
    sources.push(`packs/${pack.name}.json`);
  }
  merged = mergeLayers(merged, readJson(adapterFile));
  sources.push(`adapters/${adapter}.json`);
  merged = mergeLayers(merged, normalizeConfigLayer(overrides));
  sources.push(OVERRIDES_FILE);
  merged.adapter = adapter;
  if (packs.length && enforce) {
    const compat = checkPacks({ packs, adapter, specVersion, config: merged });
    if (!compat.ok) throw new HarnessError('PACK_INCOMPATIBLE', compat.errors.join('; '), { details: compat.errors });
  }
  return {
    $generated: { specVersion, adapter, packs: packs.map((p) => p.name), sources, warning: 'Không sửa tay' },
    ...merged,
  };
}
