// guard-edit.test.mjs — mỗi luật G01–G12 có 1 ca chặn và 1 ca cho qua.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deepMerge, DEFAULTS } from '../config.mjs';
import { decideEdit, contentAfter } from '../guard-edit.mjs';
import { hasNestedTernary } from '../content-rules.mjs';

const config = deepMerge(DEFAULTS, {
  limits: { lineLimits: { '.mjs': 20, default: 300 }, maxLineLength: 40, minFileLines: 3 },
  fileTypes: { denyCreatePatterns: ['**/*.min.js'] },
  rules: { bannedPatterns: [{ regex: 'console\\.log', why: 'không log' }] }
});
let root;
const body = (n, fill = 'const a = 1;') => Array.from({ length: n }, () => fill).join('\n') + '\n';
const write = (rel, content, extra = {}) =>
  decideEdit({ root, config, toolName: 'Write', input: { file_path: path.join(root, rel), content }, ...extra });
const rules = (res) => res.violations.map((v) => v.rule);

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, '.agent', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'big.mjs'), body(25));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('G01 vùng bảo vệ', () => {
  it('chặn builder', () => expect(rules(write('harness/x.mjs', body(5)))).toContain('G01'));
  it('cho human', () => expect(rules(write('harness/x.mjs', body(5), { role: 'human' }))).not.toContain('G01'));
});
describe('G02 tên rác', () => {
  it('chặn utils2', () => expect(rules(write('src/utils2.mjs', body(5)))).toContain('G02'));
  it('cho tên rõ', () => expect(write('src/price-format.mjs', body(5)).allow).toBe(true));
});
describe('G03 file mới quá ngắn', () => {
  it('chặn 1 dòng', () => expect(rules(write('src/a-b.mjs', body(1)))).toContain('G03'));
  it('không xét đuôi ngoài scan', () => expect(rules(write('src/a.bwt', body(1)))).not.toContain('G03'));
});
describe('G04 vượt dòng', () => {
  it('chặn file mới 30 dòng', () => expect(rules(write('src/new-big.mjs', body(30)))).toContain('G04'));
  it('file vốn đã vượt thì không chặn thêm', () => expect(rules(write('src/big.mjs', body(26)))).not.toContain('G04'));
});
describe('G05 dòng dài', () => {
  it('chặn', () => expect(rules(write('src/long-x.mjs', body(4, `const s = '${'x'.repeat(50)}';`)))).toContain('G05'));
  it('cho dòng ngắn', () => expect(rules(write('src/short-x.mjs', body(4)))).not.toContain('G05'));
});
describe('G06 ternary lồng', () => {
  it('phát hiện lồng', () => expect(hasNestedTernary('const v = a ? b : c ? d : e;')).toBe(true));
  it('2 ternary tách bằng dấu phẩy thì không', () => expect(hasNestedTernary('f(a ? 1 : 2, b ? 3 : 4)')).toBe(false));
  it('?. và ?? không tính', () => expect(hasNestedTernary('const v = a?.b ?? (c ? 1 : 2);')).toBe(false));
});
describe('G07 denyCreate', () => {
  it('chặn .min.js', () => expect(rules(write('src/vendor.min.js', body(5)))).toContain('G07'));
  it('cho .js thường', () => expect(rules(write('src/vendor-x.js', body(5)))).not.toContain('G07'));
});
describe('G08/G09 phạm vi task', () => {
  const state = (s) => fs.writeFileSync(path.join(root, '.agent', 'state', 'run-state.json'), JSON.stringify(s));
  it('chặn file ngoài files_allowed', () => {
    state({ taskId: 'F-1', filesAllowed: ['src/ok.mjs'] });
    expect(rules(write('src/khac.mjs', body(5)))).toContain('G08');
  });
  it('chặn khi vượt budget', () => {
    state({ taskId: 'F-1', touched: Array.from({ length: 12 }, (_, i) => `src/f${i}.mjs`) });
    expect(rules(write('src/khac.mjs', body(5)))).toContain('G09');
  });
  it('cho qua khi không có task chạy', () => {
    fs.rmSync(path.join(root, '.agent', 'state', 'run-state.json'));
    expect(rules(write('src/khac.mjs', body(5)))).toEqual([]);
  });
});
describe('G10 one-liner', () => {
  it('chặn dòng > 400', () => expect(rules(write('src/mini-x.mjs', body(3, 'x'.repeat(401))))).toContain('G10'));
  it('cho file thường', () => expect(rules(write('src/norm-x.mjs', body(4)))).not.toContain('G10'));
});
describe('G11 mẫu cấm', () => {
  it('chặn console.log mới', () => expect(rules(write('src/log-x.mjs', body(4, 'console.log(1);')))).toContain('G11'));
  it('dòng cũ giữ nguyên thì không', () => {
    fs.writeFileSync(path.join(root, 'src', 'old.mjs'), body(4, 'console.log(1);'));
    const res = decideEdit({ root, config, toolName: 'Edit',
      input: { file_path: path.join(root, 'src', 'old.mjs'), old_string: 'x', new_string: 'y' } });
    expect(rules(res)).not.toContain('G11');
  });
});
describe('G12 đường dẫn tuyệt đối', () => {
  it('chặn cả file .md', () => expect(rules(write('docs/a.md', `xem "${'C'}:\\Users\\a"\n`))).toContain('G12'));
  it('cho đường dẫn tương đối', () => expect(rules(write('docs/b.md', 'xem ./docs/a.md\n'))).not.toContain('G12'));
});
describe('contentAfter', () => {
  it('áp MultiEdit tuần tự', () => {
    const out = contentAfter('MultiEdit', { edits: [{ old_string: 'a', new_string: 'b' },
      { old_string: 'b', new_string: 'c', replace_all: true }] }, 'ab');
    expect(out).toBe('cc');
  });
  it('ngoài project root thì cho qua', () => {
    const res = decideEdit({ root, config, toolName: 'Write', input: { file_path: path.join(os.tmpdir(), 'z.mjs') } });
    expect(res.allow).toBe(true);
  });
});
