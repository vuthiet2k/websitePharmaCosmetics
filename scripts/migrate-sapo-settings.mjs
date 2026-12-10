// Migrate & merge configs/settings_data.json tải về từ Sapo Admin (hỗ trợ cả ID cũ và ID mới).
// Dùng: node scripts/migrate-sapo-settings.mjs <file-sapo-settings_data.json> [--apply]
// Mặc định chỉ in báo cáo diff (dry-run); thêm --apply để cập nhật configs/settings_data.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_PATH = path.join(ROOT, 'configs', 'settings_schema.json');
const DATA_PATH = path.join(ROOT, 'configs', 'settings_data.json');
const MAP_PATH = path.join(ROOT, 'scripts', 'lib', 'config-migration-map.json');

function loadJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function extractCurrent(dataObj) {
  if (!dataObj || typeof dataObj !== 'object') return {};
  if (typeof dataObj.current === 'string' && dataObj.presets && dataObj.presets[dataObj.current]) {
    return dataObj.presets[dataObj.current];
  }
  if (dataObj.current && typeof dataObj.current === 'object') return dataObj.current;
  return dataObj;
}

function buildSchemaOrder(schema) {
  const fields = [];
  for (const group of schema) {
    for (const field of group.settings || []) {
      if (!field.id) continue;
      if (field.type === 'image' && field.id.includes('.')) continue;
      fields.push(field);
    }
  }
  return fields;
}

function translateIncoming(rawIncoming, renames, validIds) {
  const translated = {};
  const renamedHits = [];
  const droppedOrphans = [];

  for (const [key, value] of Object.entries(rawIncoming)) {
    if (validIds.has(key)) {
      translated[key] = value;
      continue;
    }
    const mapped = renames[key];
    if (mapped && validIds.has(mapped)) {
      // Nếu file nhập đã có cả key mới lẫn key cũ thì ưu tiên key mới.
      if (!(mapped in rawIncoming)) {
        translated[mapped] = value;
        renamedHits.push(`${key} -> ${mapped}`);
      }
      continue;
    }
    droppedOrphans.push(key);
  }
  return { translated, renamedHits, droppedOrphans };
}

function coerceValue(field, val) {
  if (field.type === 'checkbox' && typeof val !== 'boolean') {
    return val === 'true' || val === true;
  }
  return val;
}

function resolveBaseValue(repoCurrent, field) {
  if (Object.prototype.hasOwnProperty.call(repoCurrent, field.id)) {
    return repoCurrent[field.id];
  }
  if (field.default !== undefined) return field.default;
  return '';
}

function formatSample(val) {
  const text = JSON.stringify(val);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const sourceArg = args.find((a) => !a.startsWith('--'));
  if (!sourceArg) {
    console.log('Cách dùng: npm run config:migrate-sapo -- <duong-dan-settings_data-sapo.json> [--apply]');
    console.log('  (Bỏ --apply để xem trước báo cáo diff; thêm --apply để ghi đè configs/settings_data.json)');
    process.exit(1);
  }

  const sourcePath = path.resolve(process.cwd(), sourceArg);
  if (!fs.existsSync(sourcePath)) {
    console.error(`Không tìm thấy file nguồn: ${sourceArg}`);
    process.exit(1);
  }

  const schema = loadJson(SCHEMA_PATH);
  const repoData = loadJson(DATA_PATH);
  const migMap = loadJson(MAP_PATH);
  const sapoData = loadJson(sourcePath);

  const schemaFields = buildSchemaOrder(schema);
  const validIds = new Set(schemaFields.map((f) => f.id));
  const repoCurrent = extractCurrent(repoData);
  const sapoCurrent = extractCurrent(sapoData);

  const { translated, renamedHits, droppedOrphans } = translateIncoming(
    sapoCurrent,
    migMap.renames || {},
    validIds
  );

  const merged = {};
  const diffs = [];
  for (const field of schemaFields) {
    const id = field.id;
    const hasIncoming = Object.prototype.hasOwnProperty.call(translated, id);
    const baseVal = resolveBaseValue(repoCurrent, field);
    const nextVal = hasIncoming ? coerceValue(field, translated[id]) : baseVal;
    merged[id] = nextVal;

    if (JSON.stringify(baseVal) !== JSON.stringify(nextVal)) {
      diffs.push({ id, from: baseVal, to: nextVal });
    }
  }

  console.log(`=== MIGRATE / MERGE SAPO SETTINGS (${apply ? 'APPLY' : 'DRY-RUN'}) ===`);
  console.log(`- Nguồn Sapo: ${path.relative(ROOT, sourcePath) || sourceArg}`);
  console.log(`- Key cũ tự động ánh xạ sang ID mới: ${renamedHits.length}`);
  console.log(`- Key mồ côi từ bản cũ được lọc bỏ: ${droppedOrphans.length}`);
  console.log(`- Key có giá trị thay đổi so với repo: ${diffs.length}`);
  diffs.slice(0, 25).forEach((d) => {
    console.log(`    * ${d.id}: ${formatSample(d.from)} -> ${formatSample(d.to)}`);
  });
  if (diffs.length > 25) console.log(`    … và ${diffs.length - 25} thay đổi khác`);

  if (!apply) {
    console.log('\nChưa ghi file (dry-run). Thêm --apply để áp dụng vào configs/settings_data.json.');
    return;
  }

  const nextData = {
    presets: { default: structuredClone(merged) },
    current: merged,
  };
  fs.writeFileSync(DATA_PATH, `${JSON.stringify(nextData, null, 2)}\n`, 'utf8');
  console.log('\nĐã cập nhật configs/settings_data.json (current + presets.default đồng bộ).');
}

main();
