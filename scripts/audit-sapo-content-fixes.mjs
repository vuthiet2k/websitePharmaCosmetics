#!/usr/bin/env node
// Quét dữ liệu Sapo Admin (data/*.json) theo bộ từ cấm 21/12/2026 + 6 hoạt chất thuốc + Adapalene.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const LEXICON_PATH = path.join(ROOT, 'scripts', 'lib', 'claims-lexicon.json');

const FILES = [
  { file: 'products-data.json', label: 'Sản phẩm (products)' },
  { file: 'collections-data.json', label: 'Bộ sưu tập (collections)' },
  { file: 'articles-data.json', label: 'Bài viết blog (articles)' },
  { file: 'sapo-menus.json', label: 'Menu điều hướng (sapo-menus)' },
  { file: 'pages-data.json', label: 'Trang tĩnh (pages)' },
];

const BANNED_DRUGS = /\b(MINOXIDIL|CLINDAMYCIN|DAPSONE|CLASCOTERONE|TAZAROTENE|TRIFAROTENE)\b/giu;
const ADAPALENE_RE = /\bADAPALENE\b/giu;

function loadTerms() {
  const lex = JSON.parse(fs.readFileSync(LEXICON_PATH, 'utf8'));
  return lex.terms.map((t) => ({ id: t.id, level: t.level, re: new RegExp(t.pattern, 'giu') }));
}

function stripHtml(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectStrings(node, acc = []) {
  if (typeof node === 'string') acc.push(node);
  else if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, acc);
  } else if (node && typeof node === 'object') {
    for (const val of Object.values(node)) collectStrings(val, acc);
  }
  return acc;
}

function extractRecords(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  for (const key of ['products', 'collections', 'articles', 'pages', 'menus', 'linklists', 'items']) {
    if (Array.isArray(raw[key])) return raw[key];
  }
  return Object.entries(raw).map(([k, v]) => (v && typeof v === 'object' ? { _key: k, ...v } : { _key: k, value: v }));
}

function recordTitle(rec, idx) {
  return rec.name || rec.title || rec.handle || rec.alias || rec._key || `#${idx + 1}`;
}

function scanRecord(rec, terms) {
  const flat = stripHtml(collectStrings(rec).join(' '));
  const bans = new Set();
  const warns = new Set();
  const drugs = new Set();
  let adapalene = false;

  for (const term of terms) {
    term.re.lastIndex = 0;
    if (term.re.test(flat)) {
      if (term.level === 'ban') bans.add(term.id);
      else warns.add(term.id);
    }
  }
  for (const m of flat.matchAll(BANNED_DRUGS)) drugs.add(m[1].toUpperCase());
  ADAPALENE_RE.lastIndex = 0;
  if (ADAPALENE_RE.test(flat)) adapalene = true;
  return { bans: [...bans], warns: [...warns], drugs: [...drugs], adapalene };
}

function auditFile(entry, terms) {
  const abs = path.join(DATA_DIR, entry.file);
  if (!fs.existsSync(abs)) {
    return { ...entry, missing: true, total: 0, banRecs: [], warnRecs: [], drugRecs: [], adapaleneRecs: [] };
  }
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const records = extractRecords(raw);
  const banRecs = [];
  const warnRecs = [];
  const drugRecs = [];
  const adapaleneRecs = [];

  records.forEach((rec, idx) => {
    const title = recordTitle(rec, idx);
    const res = scanRecord(rec, terms);
    if (res.bans.length) banRecs.push({ title, tags: res.bans });
    if (res.warns.length) warnRecs.push({ title, tags: res.warns });
    if (res.drugs.length) drugRecs.push({ title, tags: res.drugs });
    if (res.adapalene) adapaleneRecs.push({ title });
  });
  return { ...entry, missing: false, total: records.length, banRecs, warnRecs, drugRecs, adapaleneRecs };
}

function main() {
  const terms = loadTerms();
  const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 15);
  const reports = FILES.map((entry) => auditFile(entry, terms));

  console.log('=== BÁO CÁO RÀ SOÁT DỮ LIỆU SAPO ADMIN (BỘ TỪ CẤM 21/12/2026) ===\n');
  for (const r of reports) {
    if (r.missing) {
      console.log(`- ${r.label} (${r.file}): KHÔNG TÌM THẤY FILE`);
      continue;
    }
    console.log(
      `- ${r.label} (${r.file}): tổng ${r.total} bản ghi | từ CẤM: ${r.banRecs.length}` +
        ` | từ rủi ro (warn): ${r.warnRecs.length} | 6 hoạt chất thuốc: ${r.drugRecs.length}` +
        ` | Adapalene (chờ chốt): ${r.adapaleneRecs.length}`,
    );
    if (r.drugRecs.length) {
      console.log('    [6 hoạt chất thuốc cần gỡ]:');
      for (const item of r.drugRecs.slice(0, limit)) {
        console.log(`      • ${item.title} [${item.tags.join(', ')}]`);
      }
    }
    if (r.banRecs.length) {
      console.log(`    [Bản ghi chứa từ CẤM (hiển thị tối đa ${limit})]:`);
      for (const item of r.banRecs.slice(0, limit)) {
        console.log(`      • ${item.title} [${item.tags.join(', ')}]`);
      }
    }
  }
  const totals = reports.reduce(
    (acc, r) => ({
      ban: acc.ban + r.banRecs.length,
      warn: acc.warn + r.warnRecs.length,
      drug: acc.drug + r.drugRecs.length,
      adapalene: acc.adapalene + r.adapaleneRecs.length,
    }),
    { ban: 0, warn: 0, drug: 0, adapalene: 0 },
  );
  console.log(
    `\nTổng cộng cần rà soát Sapo Admin: ${totals.ban} bản ghi từ CẤM · ${totals.warn} bản ghi từ rủi ro` +
      ` · ${totals.drug} bản ghi chứa 6 hoạt chất thuốc · ${totals.adapalene} bản ghi nhắc Adapalene.`,
  );
}

main();
