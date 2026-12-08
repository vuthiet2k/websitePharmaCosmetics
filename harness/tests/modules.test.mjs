// modules.test.mjs — error-classifier, guard-bash, risk-gate, memory-auditor, verify, preflight.
import { describe, expect, it } from 'vitest';
import { deepMerge, DEFAULTS, lineLimitFor } from '../config.mjs';
import { classify } from '../error-classifier.mjs';
import { decideBash } from '../guard-bash.mjs';
import { assessRisk, parseGitDiff } from '../risk-gate.mjs';
import { auditProgress, auditFeatures, auditDecisions } from '../memory-auditor.mjs';
import { commandsFor } from '../verify.mjs';
import { checkNode, checkDisk, checkOrphans } from '../preflight.mjs';

describe('error-classifier', () => {
  it('EADDRINUSE là ENVIRONMENT', () => expect(classify('listen EADDRINUSE :3000', 1).code).toBe('PORT_IN_USE'));
  it('ENOSPC là DISK_FULL', () => expect(classify('ENOSPC: no space', 1).kind).toBe('ENVIRONMENT'));
  it('timeout (code null)', () => expect(classify('', null).code).toBe('TIMEOUT'));
  it('lỗi thường là CODE', () => expect(classify('AssertionError', 1).kind).toBe('CODE'));
  it('exit 0 là OK', () => expect(classify('', 0).code).toBe('OK'));
  it('pattern dự án đứng trước', () => {
    const cfg = { errorPatterns: [{ code: 'SAPO', regex: 'TakeIterator', kind: 'CODE' }] };
    expect(classify('TakeIterator ETIMEDOUT', 1, cfg).code).toBe('SAPO');
  });
});

describe('guard-bash', () => {
  const blocked = ['npm install x', 'npm i -D a', 'git commit -m x', 'git push origin main', 'rm -rf dist',
    'curl http://x', 'sed -i s/a/b/ f.js', 'python x.py', 'echo x > src/a.mjs',
    'node -e "require(\'fs\').writeFileSync(\'a\',1)"'];
  it.each(blocked)('chặn: %s', (cmd) => expect(decideBash(cmd).allow).toBe(false));
  const allowed = ['npm run build:pc', 'git status', 'git diff HEAD', 'node harness/verify.mjs', 'ls -la'];
  it.each(allowed)('cho: %s', (cmd) => expect(decideBash(cmd).allow).toBe(true));
  it('allowList thắng', () => expect(decideBash('git push origin x', { allowList: ['git push'] }).allow).toBe(true));
  it('role human cho qua', () => expect(decideBash('npm install', { role: 'human' }).allow).toBe(true));
});

describe('risk-gate', () => {
  const cfg = deepMerge(DEFAULTS, { riskPaths: ['configs/**'], riskPatterns: [{ regex: 'eval\\(', why: 'eval' }] });
  it('LOW khi nhỏ', () => expect(assessRisk(cfg, [{ file: 'a.js', added: ['x'] }]).level).toBe('LOW'));
  it('HIGH khi đụng riskPaths', () => {
    expect(assessRisk(cfg, [{ file: 'configs/s.json', added: [] }]).level).toBe('HIGH');
  });
  it('HIGH khi mẫu nguy hiểm', () => {
    expect(assessRisk(cfg, [{ file: 'a.js', added: ['eval(x)'] }]).needsHuman).toBe(true);
  });
  it('HIGH khi quá nhiều file', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ file: `f${i}.js`, added: [] }));
    expect(assessRisk(cfg, many).reasons[0]).toMatch(/13 file/);
  });
  it('parseGitDiff đếm dòng thêm và file mới', () => {
    const diff = 'diff --git a/x.js b/x.js\nnew file mode 100644\n+++ b/x.js\n+a\n+b\n-c';
    expect(parseGitDiff(diff)).toEqual([{ file: 'x.js', added: ['a', 'b'], isNew: true }]);
  });
});

describe('memory-auditor', () => {
  const entry = (n) => `## S-${n} | T | d | DONE\nSummary: s\nFiles: f\nGotchas: g\nNext: n\n`;
  it('đủ trường thì sạch', () => expect(auditProgress(`# RECENT\n${entry(1)}`).issues).toEqual([]));
  it('báo thiếu trường', () => expect(auditProgress('# RECENT\n## S-1 | T\nSummary: s\n').issues[0]).toMatch(/Files/));
  it('báo RECENT > 5', () => {
    const txt = `# RECENT\n${[1, 2, 3, 4, 5, 6].map(entry).join('')}`;
    expect(auditProgress(txt).issues.join()).toMatch(/archive/);
  });
  it('decisions cần ## Active', () => expect(auditDecisions('# x').issues.length).toBe(1));
  it('feature trùng id và thiếu files_allowed', () => {
    const res = auditFeatures({ tasks: [{ id: 'A', files_allowed: ['x'] }, { id: 'A' }] });
    expect(res.issues).toEqual(['trùng id A', 'A thiếu files_allowed']);
  });
});

describe('verify + config', () => {
  const cfg = deepMerge(DEFAULTS, {
    commands: { lint: 'npm run lint', build: 'npm run b' },
    limits: { lineLimits: { '.vue': 250 } }
  });
  it('fast chỉ lint', () => expect(commandsFor(cfg, 'fast').map((c) => c.step)).toEqual(['lint']));
  it('full bỏ lệnh null', () => expect(commandsFor(cfg, 'full').map((c) => c.step)).toEqual(['lint', 'build']));
  it('deepMerge giữ default lồng', () => expect(lineLimitFor(cfg, 'a.vue')).toBe(250));
  it('rơi về default', () => expect(lineLimitFor(cfg, 'a.txt')).toBe(300));
});

describe('preflight', () => {
  it('node thấp bị chặn', () => expect(checkNode(22, '20.1.0').ok).toBe(false));
  it('node đủ', () => expect(checkNode(22, '22.0.0').ok).toBe(true));
  it('đĩa thiếu', () => expect(checkDisk('.', 1024, () => ({ bavail: 10, bsize: 1024 })).ok).toBe(false));
  it('orphan chỉ cảnh báo', () => expect(checkOrphans('.', () => true).warn).toBe(true));
});
