// Kiểm độ phủ của lệnh verify so với dự án thật (doctor): bộ test bị bỏ sót, build không có cổng chạy,
// mở song song khi vòng lặp 1 task còn kẹt (Scale Last). Chỉ cảnh báo, không sửa gì.
import path from 'node:path';
import { readJson } from './util/fsx.mjs';
import { loadFeatureList } from './state.mjs';

// Script test cần trình duyệt/máy chủ chạy sẵn thuộc e2eCommand, không thuộc commands.test.
const E2E_RE = /\b(playwright|cypress|webdriver|puppeteer)\b/i;
const TEST_SCRIPT_RE = /^test(:|$)/;

/** Script test:* chạy được không cần máy chủ mà commands.test không gọi tới (trực tiếp hoặc qua `npm test`). */
export function missingTestScripts(scripts = {}, testCommand = '') {
  const cmd = String(testCommand ?? '');
  if (/\bnpm\s+(run\s+)?test\s*$/.test(cmd.trim()) && scripts.test) return [];
  return Object.entries(scripts)
    .filter(([name, body]) => TEST_SCRIPT_RE.test(name) && !E2E_RE.test(String(body)))
    .filter(([name, body]) => !cmd.includes(name) && !cmd.includes(String(body)))
    .map(([name]) => name);
}

/**
 * @returns {Array<{name:string, ok:boolean, detail:string}>} các mục cảnh báo cho doctor.
 */
export function commandCoverage(root, config) {
  const out = [];
  const scripts = readJson(path.join(root, 'package.json'), {})?.scripts ?? {};
  const missing = missingTestScripts(scripts, config.commands?.test);
  const testDetail = missing.length
    ? `commands.test (${config.commands?.test ?? 'null'}) bỏ sót: ${missing.join(', ')}`
    : 'commands.test phủ các script test chạy không cần máy chủ';
  out.push({ name: 'test-coverage', ok: missing.length === 0, detail: testDetail });
  const enabled = config.gates?.enabled ?? [];
  const disabled = config.gates?.disabled ?? [];
  if (config.commands?.build) {
    const runs = enabled.includes('build') && !disabled.includes('build');
    const detail = runs ? `cổng build chạy ${config.commands.build}` : 'commands.build có nhưng cổng build không bật';
    out.push({ name: 'build-gate', ok: runs, detail });
  }
  const parallel = config.orchestrator?.maxParallel ?? 1;
  if (parallel > 1) {
    const blocked = loadFeatureList(root)
      .tasks.filter((t) => t.status === 'BLOCKED')
      .map((t) => t.id);
    const detail = blocked.length
      ? `maxParallel=${parallel} khi còn ${blocked.length} task BLOCKED (${blocked.slice(0, 3).join(', ')})`
      : `maxParallel=${parallel}, không task nào BLOCKED`;
    out.push({ name: 'scale-last', ok: blocked.length === 0, detail });
  }
  return out;
}
