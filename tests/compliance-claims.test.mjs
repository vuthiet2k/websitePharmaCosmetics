import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const claims = require('../scripts/lib/claims-check.js');

function scanSnippet(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-claims-'));
  const file = path.join(dir, 'sample.bwt');
  fs.writeFileSync(file, content, 'utf8');
  try {
    return claims.checkTheme([file], dir, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('phát hiện đủ từ cấm Nhóm 1 và Nhóm 2 (21/12/2026)', () => {
  const sample = [
    'Đội ngũ chuyên gia da liễu tư vấn chuẩn y khoa.',
    'Đào thải độc tố và kích hoạt tuần hoàn mao mạch.',
    'Tái sinh collagen trung bì sâu, căng bóng tức thì.',
  ].join('\n');
  const res = scanSnippet(sample);
  const ids = new Set(res.bans.map((b) => b.id));
  for (const id of [
    'da-lieu',
    'chuan-y-khoa',
    'dao-thai-doc-to',
    'tuan-hoan-mao-mach',
    'tai-sinh-collagen',
    'cang-bong-tuc-thi',
  ]) {
    assert.ok(ids.has(id), `Thiếu từ cấm: ${id}`);
  }
});

test('phát hiện nhóm warn mới (lâm sàng, trị mụn, tái sinh)', () => {
  const sample = 'Phác đồ thẩm mỹ lâm sàng giúp trị mụn và tái sinh bề mặt da.';
  const res = scanSnippet(sample);
  assert.equal(res.bans.length, 0);
  const overIds = new Set(res.over.map((o) => o.id));
  for (const id of ['lam-sang', 'tri-mun', 'tai-sinh']) {
    assert.ok(overIds.has(id), `Thiếu cảnh báo mới: ${id}`);
  }
});

test('không báo lỗi giả với câu disclaimer phủ định hợp pháp', () => {
  const disclaimer = 'Kết quả là gợi ý tự động để tham khảo, không phải chẩn đoán y khoa và không thay thế đánh giá trực tiếp.';
  const res = scanSnippet(disclaimer);
  assert.equal(res.bans.length, 0);
  assert.equal(res.warnTotal, 0);
});
