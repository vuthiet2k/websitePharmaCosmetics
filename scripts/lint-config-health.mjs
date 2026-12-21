// Kiểm tra sức khoẻ configs/settings_schema.json + settings_data.json (2026-12-10).
// Chặn: trùng ID, checkout_*, màu ngoài nhóm #1 (UI-0), thiếu/thừa default theo chuẩn Sapo,
// header rỗng, key mồ côi/thiếu trong settings_data, lệch presets.default, và sai tiền tố nhóm.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBloat } from './lib/config-bloat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_PATH = path.join(ROOT, 'configs', 'settings_schema.json');
const DATA_PATH = path.join(ROOT, 'configs', 'settings_data.json');

const NEED_DEFAULT = new Set(['text', 'textarea', 'checkbox', 'color', 'select', 'radio']);
const FORBID_DEFAULT = new Set(['image', 'collection', 'blog', 'page', 'link_list', 'snippet', 'font']);
const COLOR_GROUP = 'Thương hiệu & Màu sắc';

// Quy ước tiền tố theo 15 nhóm gọn theo trang & tần suất dùng (15/12/2026;
// ảnh đuôi file Sapo như favicon.png được miễn).
const GROUP_PREFIXES = {
  'Thương hiệu & Màu sắc': [
    'color_', 'header_topbar_', 'header_logo_', 'theme_', 'collection_hero_usp_',
  ],
  'Cảnh báo lừa đảo': ['delivery_alert_'],
  'Khuyến mãi & Voucher': [
    'header_banner_', 'header_promo_btn_', 'header_live_', 'home_flashsale_',
    'promo_coupon_home_', 'promo_',
  ],
  'Trang chủ — Hero Banner': ['home_hero_'],
  'Đầu trang & Điều hướng': ['header_', 'mobile_'],
  'Trang chủ — Nội dung': ['home_', 'portal_'],
  'Trang Danh mục': ['card_', 'collection_', 'filter_'],
  'Trang Sản phẩm': ['product_recent_', 'product_upsell_', 'product_', 'return_policy_', 'shipping_policy_'],
  'Trang Liệu trình & Dịch vụ': ['lt_', 'spa_'],
  'Trang Giỏ hàng': ['cart_'],
  'Trang Blog, Video & Trước–Sau': ['blog_', 'clinical_', 'feed_', 'news_', 'video_'],
  'Trang Giới thiệu & Chuyên khoa': [
    'about_', 'clinical_', 'expert_', 'ingredient_', 'loyalty_', 'testimonial_',
  ],
  'Trợ lý AI, Soi da & CRM': ['ai_chat_', 'crm_', 'ai_skin_scan_', 'quiz_', 'skin_'],
  'Chân trang & Liên hệ': ['footer_', 'booking_', 'contact_', 'store_'],
  'Tài khoản, SEO & Hệ thống': ['account_', 'auth_', 'business_', 'geo_', 'seo_', 'system_'],
};

function readJson(filePath, errors) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`Không parse được ${path.relative(ROOT, filePath)}: ${err.message}`);
    return null;
  }
}

function isAssetImageId(field) {
  return field.type === 'image' && typeof field.id === 'string' && field.id.includes('.');
}

function checkGroupFields(group, seenIds, expectedDataIds, errors) {
  const settings = Array.isArray(group.settings) ? group.settings : [];
  const allowedPrefixes = GROUP_PREFIXES[group.name];
  let prevHeader = null;

  for (const field of settings) {
    if (field.type === 'header') {
      if (prevHeader) errors.push(`[${group.name}] Header rỗng không có trường con: "${prevHeader}"`);
      prevHeader = field.content || '(trống)';
      continue;
    }
    prevHeader = null;
    if (field.type === 'paragraph') continue;

    const id = field.id;
    if (!id) {
      errors.push(`[${group.name}] Trường kiểu "${field.type}" thiếu id`);
      continue;
    }
    if (seenIds.has(id)) errors.push(`[${group.name}] Trùng id: ${id}`);
    seenIds.add(id);

    if (id.startsWith('checkout_')) errors.push(`[${group.name}] Cấm id hệ thống Sapo: ${id}`);
    if (field.type === 'color' && group.name !== COLOR_GROUP) {
      errors.push(`[${group.name}] Trường màu "${id}" phải nằm trong "${COLOR_GROUP}" (UI-0)`);
    }
    if (NEED_DEFAULT.has(field.type) && field.default === undefined) {
      errors.push(`[${group.name}] Thiếu default trên trường ${field.type}: ${id}`);
    }
    if (FORBID_DEFAULT.has(field.type) && field.default !== undefined) {
      errors.push(`[${group.name}] Sapo cấm default trên kiểu ${field.type}: ${id}`);
    }
    if (allowedPrefixes && !isAssetImageId(field)) {
      const ok = allowedPrefixes.some((pfx) => id.startsWith(pfx));
      if (!ok) {
        errors.push(`[${group.name}] ID "${id}" lệch tiền tố nhóm (${allowedPrefixes.join(', ')})`);
      }
    }
    if (!isAssetImageId(field)) expectedDataIds.add(id);
  }

  if (prevHeader) errors.push(`[${group.name}] Header rỗng ở cuối nhóm: "${prevHeader}"`);
}

function checkSettingsData(data, expectedDataIds, errors) {
  const current = data && typeof data.current === 'object' ? data.current : null;
  const preset = data && data.presets && typeof data.presets.default === 'object' ? data.presets.default : null;

  if (!current) {
    errors.push('settings_data.json thiếu object "current"');
    return;
  }
  const currentKeys = Object.keys(current);
  const orphans = currentKeys.filter((k) => !expectedDataIds.has(k));
  const missing = [...expectedDataIds].filter((k) => !(k in current));

  if (orphans.length) {
    errors.push(`settings_data.current có ${orphans.length} key mồ côi: ${orphans.slice(0, 10).join(', ')}`);
  }
  if (missing.length) {
    errors.push(`settings_data.current thiếu ${missing.length} key từ schema: ${missing.slice(0, 10).join(', ')}`);
  }
  if (!preset) {
    errors.push('settings_data.json thiếu "presets.default"');
    return;
  }
  const presetKeys = new Set(Object.keys(preset));
  const presetOrphans = [...presetKeys].filter((k) => !expectedDataIds.has(k));
  const presetMissing = [...expectedDataIds].filter((k) => !presetKeys.has(k));
  if (presetOrphans.length || presetMissing.length) {
    errors.push(
      `presets.default lệch schema (thừa ${presetOrphans.length}, thiếu ${presetMissing.length})`
    );
  }
}

function main() {
  const errors = [];
  const schema = readJson(SCHEMA_PATH, errors);
  const data = readJson(DATA_PATH, errors);
  if (!Array.isArray(schema) || !data) {
    errors.forEach((e) => console.error(`  x ${e}`));
    process.exit(1);
  }

  const seenIds = new Set();
  const expectedDataIds = new Set();
  for (const group of schema) {
    checkGroupFields(group, seenIds, expectedDataIds, errors);
  }
  checkSettingsData(data, expectedDataIds, errors);
  const bloat = checkBloat(schema, ROOT, errors);

  if (errors.length) {
    console.error(`lint:config-health FAIL (${errors.length} lỗi):`);
    errors.slice(0, 30).forEach((e) => console.error(`  x ${e}`));
    if (errors.length > 30) console.error(`  … và ${errors.length - 30} lỗi khác`);
    process.exit(1);
  }

  console.log(
    `lint:config-health: OK (${schema.length} nhóm, ${seenIds.size} trường schema, ` +
    `${expectedDataIds.size} key data đồng bộ, 0 màu rò rỉ, 0 key mồ côi)`
  );
  console.log(
    `  Zero-Bloat: ${bloat.fields} trường, ${bloat.slots} slot đánh số, ` +
    `${bloat.dead.length} dead key (chưa dùng trong templates/snippets/layouts/assets)`
  );
}

main();
