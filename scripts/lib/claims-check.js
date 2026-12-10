'use strict';

/*
 * scripts/lib/claims-check.js — 10/12/2026 (chủ dự án): kiểm tra lời quảng cáo mỹ phẩm rủi ro.
 * Dùng bởi scripts/compliance-lint.js; bộ từ ngữ ở scripts/lib/claims-lexicon.json.
 *   - Theme (templates/snippets/layouts/configs): đếm theo file × từ. Chú thích code bị bỏ qua vì
 *     khách không thấy. level "ban" ⇒ luôn lỗi; "warn" ⇒ lỗi khi vượt scripts/compliance-baseline.json
 *     (chặn chỗ MỚI, không bắt sửa ngược nội dung cũ — cùng cách với lint-guardrails).
 *   - Dữ liệu Sapo (data/*.json, bản chụp từ Sapo Admin): chỉ BÁO CÁO để sửa tay trong Admin.
 */

const fs = require('fs');
const path = require('path');

const LEXICON_PATH = path.join(__dirname, 'claims-lexicon.json');
const BASELINE_PATH = path.join(__dirname, '..', 'compliance-baseline.json');

// Chú thích Liquid / HTML / CSS-JS khối: thay bằng khoảng trắng, giữ số dòng để báo đúng vị trí.
const COMMENT_RES = [
  /\{%-*\s*comment\s*-*%\}[\s\S]*?\{%-*\s*endcomment\s*-*%\}/g,
  /<!--[\s\S]*?-->/g,
  /\/\*[\s\S]*?\*\//g,
];

function loadTerms() {
  const lexicon = JSON.parse(fs.readFileSync(LEXICON_PATH, 'utf8'));
  return lexicon.terms.map((term) => ({ ...term, re: new RegExp(term.pattern, 'giu') }));
}

function stripComments(source) {
  return COMMENT_RES.reduce((text, re) => text.replace(re, (m) => m.replace(/[^\n]/g, ' ')), source);
}

// settings_schema: chỉ giá trị "default" hiện cho khách; label/info/header là chữ trong Admin.
function prepareSource(rel, raw) {
  if (rel.endsWith('settings_schema.json')) {
    return raw.split('\n').map((line) => (/^\s*"default"\s*:/.test(line) ? line : '')).join('\n');
  }
  if (rel.endsWith('.json')) return raw;
  return stripComments(raw);
}

function scanText(source, terms) {
  const hits = [];
  source.normalize('NFC').split('\n').forEach((line, index) => {
    for (const term of terms) {
      for (const match of line.matchAll(term.re)) {
        const start = Math.max(0, match.index - 50);
        hits.push({ id: term.id, level: term.level, line: index + 1, text: line.slice(start, start + 110).trim() });
      }
    }
  });
  return hits;
}

function countWarn(hits) {
  const counts = {};
  for (const hit of hits) {
    if (hit.level === 'warn') counts[hit.id] = (counts[hit.id] || 0) + 1;
  }
  return counts;
}

function readBaseline() {
  if (!fs.existsSync(BASELINE_PATH)) return {};
  return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
}

// files: đường dẫn tuyệt đối; trả về chỗ cấm, chỗ vượt baseline, tổng warn; ghi baseline nếu updateBaseline.
function checkTheme(files, root, updateBaseline) {
  const terms = loadTerms();
  const baseline = updateBaseline ? {} : readBaseline();
  const next = {};
  const bans = [];
  const over = [];
  let warnTotal = 0;
  for (const file of files) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const hits = scanText(prepareSource(rel, fs.readFileSync(file, 'utf8')), terms);
    hits.filter((hit) => hit.level === 'ban').forEach((hit) => bans.push({ file: rel, ...hit }));
    const counts = countWarn(hits);
    if (Object.keys(counts).length > 0) next[rel] = counts;
    for (const [id, count] of Object.entries(counts)) {
      warnTotal += count;
      const allowed = (baseline[rel] || {})[id] || 0;
      if (count > allowed) over.push({ file: rel, id, count, allowed, sample: hits.find((h) => h.id === id) });
    }
  }
  if (updateBaseline) {
    const sorted = Object.fromEntries(Object.keys(next).sort().map((key) => [key, next[key]]));
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(sorted, null, 2) + '\n');
  }
  return { bans, over, warnTotal, terms };
}

function walkJson(value, keyPath, visit) {
  if (typeof value === 'string') visit(value, keyPath);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) walkJson(child, keyPath.concat(key), visit);
  }
}

// Báo cáo nội dung nằm trong Sapo Admin (sản phẩm, danh mục, menu, bài viết, trang).
function scanSapoData(dataDir) {
  const terms = loadTerms();
  const found = [];
  if (!fs.existsSync(dataDir)) return found;
  for (const name of fs.readdirSync(dataDir).filter((n) => n.endsWith('.json')).sort()) {
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
    walkJson(data, [], (text, keyPath) => {
      const flat = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      for (const hit of scanText(flat, terms)) {
        found.push({ file: name, where: keyPath.join('.').slice(0, 70), ...hit });
      }
    });
  }
  return found;
}

module.exports = { checkTheme, scanSapoData, BASELINE_PATH };
