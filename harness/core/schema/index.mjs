// Open Harness Protocol (spec/schemas): nạp schema, giải catalog file → schema, validate tài liệu JSON.
import fs from 'node:fs';
import path from 'node:path';
import { matchAny } from '../util/glob.mjs';
import { createValidator } from './validate.mjs';

export const SCHEMA_DIR = path.join('spec', 'schemas');
export const DRAFT = 'https://json-schema.org/draft/2020-12/schema';

/** @returns {{registry:Record<string,object>, catalog:object, validate:Function}} */
export function loadProtocol(brainRoot) {
  const dir = path.join(brainRoot, SCHEMA_DIR);
  const registry = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.schema.json'))) {
    registry[f] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  const catalog = JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8'));
  return { registry, catalog, validate: createValidator(registry) };
}

/** Gốc chứa spec/schemas cho một dự án: bản vendor `harness/` hoặc chính dự án (brain tự host). */
export function protocolRoot(root) {
  const vendored = path.join(root, 'harness');
  return fs.existsSync(path.join(vendored, SCHEMA_DIR, 'catalog.json')) ? vendored : root;
}

/** Schema cho một file (đường dẫn tương đối, `/`): tên schema | 'external' | null (không có trong catalog). */
export function schemaFor(catalog, rel) {
  if (rel in (catalog.external ?? {})) return 'external';
  return catalog.entries.find((e) => matchAny(rel, [e.glob]))?.schema ?? null;
}

/** Kiểm siêu dữ liệu của chính các schema (draft, $id khớp tên file, có title). */
export function checkSchemaFiles(registry) {
  const errors = [];
  for (const [file, s] of Object.entries(registry)) {
    if (s.$schema !== DRAFT) errors.push(`${file}: $schema phải là ${DRAFT}`);
    if (!s.$id?.endsWith(`/${file}`)) errors.push(`${file}: $id phải kết thúc bằng /${file}`);
    if (!s.title) errors.push(`${file}: thiếu title`);
  }
  return errors;
}

/** Validate một tài liệu theo tên schema; trả danh sách lỗi dạng chuỗi `path: message`. */
export function validateDoc(protocol, schemaName, doc) {
  const r = protocol.validate(doc, schemaName);
  return r.errors.map((e) => `${e.path}: ${e.message}`);
}
