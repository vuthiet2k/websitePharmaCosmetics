// risk-gate.mjs — chấm rủi ro thay đổi: đường dẫn nhạy cảm, mẫu nguy hiểm, kích thước diff (docs/05 §4).
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';
import { matchAny } from './content-rules.mjs';
import { findProjectRoot } from './paths.mjs';

/** changes: [{ file, added: string[], isNew }] */
export function assessRisk(config, changes) {
  const reasons = [];
  const diffLines = changes.reduce((n, c) => n + (c.added?.length ?? 0), 0);
  const newFiles = changes.filter((c) => c.isNew).length;
  if (changes.length > config.budget.maxChangedFiles) reasons.push(`đổi ${changes.length} file`);
  if (newFiles > config.budget.maxNewFiles) reasons.push(`tạo ${newFiles} file mới`);
  if (diffLines > config.budget.maxDiffLines) reasons.push(`diff ${diffLines} dòng`);
  for (const c of changes) {
    if (matchAny(c.file, config.riskPaths ?? [])) reasons.push(`đụng vùng rủi ro ${c.file}`);
    for (const p of config.riskPatterns ?? []) {
      const re = new RegExp(p.regex ?? p);
      if ((c.added ?? []).some((l) => re.test(l))) reasons.push(`${c.file}: ${p.why ?? re.source}`);
    }
  }
  const level = reasons.length === 0 ? 'LOW' : 'HIGH';
  return { level, needsHuman: level === 'HIGH', reasons, stats: { files: changes.length, newFiles, diffLines } };
}

export function parseGitDiff(text) {
  const changes = [];
  let cur = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      cur = { file: line.split(' b/')[1], added: [], isNew: false };
      changes.push(cur);
    } else if (cur && line.startsWith('new file')) cur.isNew = true;
    else if (cur && line.startsWith('+') && !line.startsWith('+++')) cur.added.push(line.slice(1));
  }
  return changes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = findProjectRoot();
  const diff = spawnSync('git', ['diff', 'HEAD', '--no-color'], { cwd: root, encoding: 'utf8' }).stdout ?? '';
  const res = assessRisk(loadConfig(root), parseGitDiff(diff));
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  process.exitCode = res.needsHuman ? 4 : 0;
}
