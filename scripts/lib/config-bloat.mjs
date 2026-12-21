// Chốt chặn Zero-Bloat cho configs/settings_schema.json (2026-12-13, ma trận SSOT + Native-First).
// - MAX_SCHEMA_FIELDS: trần số trường; chỉ được hạ dần khi dọn, không được nâng.
// - MAX_NUMBERED_SLOTS: trần slot đánh số `_1_.._N_` (vd home_banner_2_image, footer_link_3).
// - Dead key: id có trong schema nhưng không xuất hiện trong templates/, snippets/, layouts/, assets/.
import fs from 'node:fs';
import path from 'node:path';

// Baseline đo ngày 15/12/2026 (đợt dọn config: tách công tắc cảnh báo giỏ hàng, xoá 32 trường chết/trùng).
export const MAX_SCHEMA_FIELDS = 836;
export const MAX_NUMBERED_SLOTS = 266;
export const MAX_DEAD_KEYS = 0;
export const MAX_SCHEMA_GROUPS = 15; // 15 nhóm gọn theo trang & tần suất dùng (tách riêng Cảnh báo lừa đảo)
export const MAX_FIELDS_PER_GROUP = 120; // Chặn gom nồi quá dài như đợt 7 nhóm (từng lên tới 258 trường/nhóm)

export const SLOT_PATTERN = /_\d+(_|$)/;
const SOURCE_DIRS = ['templates', 'snippets', 'layouts', 'assets'];
const BINARY_EXT = /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|otf|mp4|webm|zip|map)$/i;

function collectText(dir, chunks) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectText(full, chunks);
    } else if (!BINARY_EXT.test(entry.name)) {
      chunks.push(fs.readFileSync(full, 'utf8'));
    }
  }
}

// Gom toàn bộ mã nguồn theme thành 1 chuỗi để tra id (đủ nhanh với ~1.500 id).
export function loadThemeSource(root) {
  const chunks = [];
  for (const dir of SOURCE_DIRS) collectText(path.join(root, dir), chunks);
  return chunks.join('\n');
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Khớp nguyên từ: "home_title" không được tính là dùng khi chỉ thấy "home_title_2".
export function isKeyUsed(id, source) {
  const re = new RegExp(`(^|[^A-Za-z0-9_])${escapeRegex(id)}($|[^A-Za-z0-9_])`);
  return re.test(source);
}

export function listSchemaFields(schema) {
  const fields = [];
  for (const group of schema) {
    for (const field of group.settings || []) {
      if (field.id) fields.push({ group: group.name, id: field.id, type: field.type });
    }
  }
  return fields;
}

// Key ghép động: `clinical_step_{{ i }}_title`, `${i}`, hoặc `'lt_step_' | append: i | append: '_text'`.
export function collectDynamicPatterns(source) {
  const patterns = [];
  const tpl = /([a-z][a-z0-9_]*_)(?:\{\{-?\s*[\w.]+\s*-?\}\}|\$\{[\w.]+\})([a-z0-9_.]*)/g;
  for (const m of source.matchAll(tpl)) {
    patterns.push(new RegExp(`^${escapeRegex(m[1])}\\d+${escapeRegex(m[2])}$`));
  }
  const app = /'([a-z][a-z0-9_]*_)'\s*\|\s*append:\s*\w+(?:\s*\|\s*append:\s*'([a-z0-9_.]*)')?/g;
  for (const m of source.matchAll(app)) {
    patterns.push(new RegExp(`^${escapeRegex(m[1])}\\d+${escapeRegex(m[2] || '')}$`));
  }
  return patterns;
}

export function findDeadKeys(fields, source) {
  const dynamic = collectDynamicPatterns(source);
  return fields.filter((f) => !isKeyUsed(f.id, source) && !dynamic.some((re) => re.test(f.id)));
}

export function checkBloat(schema, root, errors) {
  const fields = listSchemaFields(schema);
  const slots = fields.filter((f) => SLOT_PATTERN.test(f.id));
  const dead = findDeadKeys(fields, loadThemeSource(root));

  if (schema.length > MAX_SCHEMA_GROUPS) {
    errors.push(`Schema có ${schema.length} nhóm, vượt MAX_SCHEMA_GROUPS=${MAX_SCHEMA_GROUPS} (Zero-Bloat)`);
  }
  for (const group of schema) {
    const count = (group.settings || []).filter((f) => f.id).length;
    if (count > MAX_FIELDS_PER_GROUP) {
      errors.push(`[${group.name}] có ${count} trường, vượt MAX_FIELDS_PER_GROUP=${MAX_FIELDS_PER_GROUP}`);
    }
  }
  if (fields.length > MAX_SCHEMA_FIELDS) {
    errors.push(`Schema có ${fields.length} trường, vượt MAX_SCHEMA_FIELDS=${MAX_SCHEMA_FIELDS} (Zero-Bloat)`);
  }
  if (slots.length > MAX_NUMBERED_SLOTS) {
    const sample = slots.slice(-5).map((f) => f.id).join(', ');
    errors.push(`Slot đánh số tăng lên ${slots.length} > baseline ${MAX_NUMBERED_SLOTS} (cấm thêm): ${sample}`);
  }
  if (dead.length > MAX_DEAD_KEYS) {
    const sample = dead.slice(0, 10).map((f) => f.id).join(', ');
    errors.push(`Dead key tăng lên ${dead.length} > baseline ${MAX_DEAD_KEYS}: ${sample}`);
  }
  return { fields: fields.length, slots: slots.length, dead };
}
