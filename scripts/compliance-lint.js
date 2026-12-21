#!/usr/bin/env node
/**
 * scripts/compliance-lint.js — REOPEN 2026-09-10 (ADR-007/T-95)
 *
 * Quét templates/snippets/data theo RULE-P0-02/RULE-P0-06 (xlsx
 * "Pharma Cosmetics-20260910T092731Z-1-001/Pharma Cosmetics/*.xlsx"):
 *   - Cấm nhắc tới cơ quan y tế nhà nước / hàm ý cấp phép chính thức
 *     ("Bộ Y Tế", "cấp phép", "chứng nhận y tế", "cơ quan y tế").
 *   - Danh xưng "Bác sĩ"/"BS." được CẢNH BÁO (không tự động throw lỗi build) vì đây là nội
 *     dung/tên riêng cần con người rà soát từng chỗ trước khi đổi sang "Chuyên gia" — đổi tự
 *     động có thể làm sai lệch bằng cấp chuyên khoa (CKI/CKII) đã ghi trong data/doctors.js.
 *
 *   - 10/12/2026 (chủ dự án): thêm kiểm tra LỜI QUẢNG CÁO mỹ phẩm (scripts/lib/claims-check.js,
 *     bộ từ ngữ scripts/lib/claims-lexicon.json) cho theme + configs; dữ liệu Sapo chỉ báo cáo.
 *
 * Đây là "Audit Gatekeeper" chạy CỤC BỘ (không phải CI/CD tự động, ADR-001/ADR-007) — evidence
 * E2 (log thực thi), người vận hành xem log rồi quyết định sửa/không sửa. Chạy trong build:sapo.
 *
 * Usage: node scripts/compliance-lint.js [--fail-on-warn] [--strict] [--update-baseline] [--sapo]
 *   --strict           exit 1 khi lời quảng cáo rủi ro MỚI vượt scripts/compliance-baseline.json.
 *   --update-baseline  ghi lại baseline theo số hiện tại (chỉ chạy khi đã chủ động chấp nhận).
 *   --sapo             liệt kê từng chỗ trong dữ liệu Sapo (data/*.json) cần sửa tay trong Admin.
 */

const fs = require('fs');
const path = require('path');
const claims = require('./lib/claims-check');

const ROOT = path.join(__dirname, '..');
const SCAN_DIRS = ['templates', 'snippets', 'layouts', 'data'];
const EXCLUDE_DIRS = ['node_modules', 'dist', '.git'];

// RULE-P0-06 — vi phạm CỨNG (build phải fail nếu gặp).
const BANNED_PATTERNS = [
  { re: /Bộ\s*Y\s*Tế/gi, label: 'Nhắc tới "Bộ Y Tế" (cơ quan y tế nhà nước)' },
  { re: /cấp\s*phép/gi, label: 'Ngôn từ "cấp phép" (hàm ý chứng nhận chính thức từ cơ quan quản lý)' },
  { re: /chứng\s*nhận\s*y\s*tế/gi, label: 'Ngôn từ "chứng nhận y tế"' },
  { re: /cơ\s*quan\s*y\s*tế/gi, label: 'Nhắc tới "cơ quan y tế"' },
];

// Nhóm 3 (21/12/2026) — 6 hoạt chất thuốc cấm quảng bá như mỹ phẩm trong theme.
const BANNED_DRUG_RE = /\b(MINOXIDIL|CLINDAMYCIN|DAPSONE|CLASCOTERONE|TAZAROTENE|TRIFAROTENE)\b/gi;
const DRUG_FILTER_LINE_RE = /assign\s+(?:pc_)?(?:ing|hc)_drugs\s*=|{%-?\s*comment|\/\/|^\s*\*/i;

// RULE-P0-02 — danh xưng CẢNH BÁO (cần rà soát thủ công, không tự throw).
const WARN_PATTERNS = [
  { re: /\bBS\.\s?CK[I]{1,2}\b/g, label: 'Danh xưng "BS. CKI/CKII" — cân nhắc chuẩn hoá "Chuyên gia"' },
  { re: /\bBác\s*sĩ\b/gi, label: 'Danh xưng "Bác sĩ" — cân nhắc chuẩn hoá "Chuyên gia" (RULE-P0-02)' },
];

function walk(dir, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDE_DIRS.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(bwt|js|json)$/.test(entry.name)) files.push(full);
  }
}

function scanFile(file, violations, warnings) {
  const content = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  const lines = content.split('\n');

  for (const { re, label } of BANNED_PATTERNS) {
    lines.forEach((line, i) => {
      if (re.test(line)) violations.push({ file: rel, line: i + 1, label, text: line.trim().slice(0, 120) });
      re.lastIndex = 0;
    });
  }
  if (!rel.startsWith(`data${path.sep}`)) {
    lines.forEach((line, i) => {
      if (DRUG_FILTER_LINE_RE.test(line)) return;
      if (BANNED_DRUG_RE.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          label: 'Hoạt chất thuốc cấm quảng bá như mỹ phẩm (Nhóm 3 — 21/12/2026)',
          text: line.trim().slice(0, 120),
        });
      }
      BANNED_DRUG_RE.lastIndex = 0;
    });
  }
  for (const { re, label } of WARN_PATTERNS) {
    lines.forEach((line, i) => {
      if (re.test(line)) warnings.push({ file: rel, line: i + 1, label, text: line.trim().slice(0, 120) });
      re.lastIndex = 0;
    });
  }
}

function main() {
  const files = [];
  for (const d of SCAN_DIRS) {
    const full = path.join(ROOT, d);
    if (fs.existsSync(full)) walk(full, files);
  }

  const violations = [];
  const warnings = [];
  for (const f of files) scanFile(f, violations, warnings);

  console.log(`compliance-lint: quét ${files.length} file trong [${SCAN_DIRS.join(', ')}]`);
  console.log(`  Vi phạm CỨNG (RULE-P0-06): ${violations.length}`);
  console.log(`  Cảnh báo danh xưng (RULE-P0-02): ${warnings.length}`);

  if (violations.length > 0) {
    console.log('\n=== VI PHẠM CỨNG ===');
    violations.forEach(v => console.log(`  ${v.file}:${v.line} — ${v.label}\n    "${v.text}"`));
  }

  const failOnWarn = process.argv.includes('--fail-on-warn');
  if (warnings.length > 0) {
    console.log(`\n=== CẢNH BÁO DANH XƯNG (${warnings.length} chỗ, xem log đầy đủ trong evidence file) ===`);
    console.log('  Không tự động sửa (cần rà soát thủ công từng trường hợp — xem T-95 resolution');
    console.log('  trong .project-agent/EXECUTION_PLAN.yaml để biết vì sao).');
  }

  const claimFailed = reportClaims(files.filter((f) => !isDataFile(f)));
  if (violations.length > 0 || claimFailed || (failOnWarn && warnings.length > 0)) {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

function isDataFile(file) {
  return path.relative(ROOT, file).split(path.sep)[0] === 'data';
}

// Lời quảng cáo: theme + configs bị chặn; data/ (bản chụp Sapo Admin) chỉ báo cáo. Trả về true nếu phải fail.
function reportClaims(themeFiles) {
  const configFiles = [];
  walk(path.join(ROOT, 'configs'), configFiles);
  const update = process.argv.includes('--update-baseline');
  const result = claims.checkTheme(themeFiles.concat(configFiles.filter((f) => f.endsWith('.json'))), ROOT, update);
  const label = Object.fromEntries(result.terms.map((t) => [t.id, `${t.reason} → gợi ý: ${t.suggest}`]));
  console.log(`\nLời quảng cáo (theme + configs): từ bị cấm ${result.bans.length}`
    + ` · từ rủi ro ${result.warnTotal} · vượt baseline ${result.over.length}`);
  result.bans.forEach((b) => console.log(`  [CẤM] ${b.file}:${b.line} — ${label[b.id]}\n    "${b.text}"`));
  result.over.forEach((o) => console.log(`  [MỚI] ${o.file}:${o.sample.line} — ${o.id} ${o.count}/${o.allowed}`
    + ` — ${label[o.id]}\n    "${o.sample.text}"`));
  if (update) console.log(`  Đã ghi baseline: ${path.relative(ROOT, claims.BASELINE_PATH)}`);

  const sapo = claims.scanSapoData(path.join(ROOT, 'data'));
  const sapoBans = sapo.filter((s) => s.level === 'ban');
  const sapoHint = process.argv.includes('--sapo') ? '' : ' (thêm --sapo để xem từng chỗ)';
  console.log(`Dữ liệu Sapo (sửa tay trong Admin): từ bị cấm ${sapoBans.length}`
    + ` · từ rủi ro ${sapo.length - sapoBans.length}${sapoHint}`);
  if (process.argv.includes('--sapo')) {
    sapoBans.concat(sapo.filter((s) => s.level !== 'ban'))
      .forEach((s) => console.log(`  [${s.level}] ${s.file} ${s.where} — ${s.id}\n    "${s.text}"`));
  }
  return result.bans.length > 0 || (process.argv.includes('--strict') && result.over.length > 0);
}

main();
