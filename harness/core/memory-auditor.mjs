// memory-auditor (docs/05 §2.5, P7): read-only, tất định, không LLM. Xuất auditor-report.md, không tự sửa.
import path from 'node:path';
import { readJson, readText, exists, writeText, hashFile, nowIso } from './util/fsx.mjs';
import { projectPaths } from './paths.mjs';
import { loadFeatureList } from './state.mjs';
import { git, isGitRepo } from './verify/git.mjs';
import { ABSOLUTE_PATH_RE, pragmaAllows } from './rules/content-rules.mjs';
import { matchAny } from './util/glob.mjs';
import { sectionMarkers } from './lock.mjs';
import { verifyAudit } from './governance/audit.mjs';

function finding(list, level, message, source) {
  list.push({ level, message, source });
}

export function auditCommits(root, tasks, out) {
  if (!isGitRepo(root)) {
    finding(out, 'warning', 'Không phải git repo — bỏ qua đối chiếu commit', 'git');
    return;
  }
  const log = git(root, ['log', '--format=%H%x09%s', '-n', '2000'], { allowFail: true }).stdout;
  const subjects = log
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t')[1] ?? '');
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks.filter((x) => x.status === 'DONE')) {
    // Historical and compacted tasks can reference a real implementation commit with a different subject.
    const recorded = typeof t.commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(t.commit);
    const reachable =
      recorded && git(root, ['merge-base', '--is-ancestor', t.commit, 'HEAD'], { allowFail: true }).code === 0;
    if (!reachable && !subjects.some((s) => s.startsWith(`${t.id}:`)))
      finding(out, 'error', `Task DONE ${t.id} không có commit "${t.id}:"`, 'git log');
  }
  for (const s of subjects) {
    const m = /^([A-Z]+-\d+):/.exec(s);
    if (m && !ids.has(m[1])) finding(out, 'warning', `Commit "${s}" không có task tương ứng`, 'feature_list.json');
  }
}

export function auditNotes(root, caps, out) {
  const p = projectPaths(root);
  for (const [file, label] of [
    [p.progress, 'progress.txt'],
    [p.decisions, 'decisions.md'],
  ]) {
    const text = readText(file, '');
    for (const m of text.matchAll(/(?:^|[\s(`])((?:src|lib|app|tests?|core)\/[\w./-]+\.\w+)/gm)) {
      if (!exists(path.join(root, m[1])))
        finding(out, 'warning', `${label} nhắc file không còn tồn tại: ${m[1]}`, label);
    }
  }
  const allExports = new Set(Object.values(caps?.files ?? {}).flatMap((f) => f.exports));
  const decisions = readText(p.decisions, '');
  const active = decisions.split('## Proposed')[0];
  for (const m of active.matchAll(/`(\w+)\(\)`/g)) {
    if (caps && !allExports.has(m[1]))
      finding(out, 'warning', `decisions Active nhắc ${m[1]}() không có trong capabilities`, 'capabilities.json');
  }
}

export function auditLock(root, out) {
  const p = projectPaths(root);
  const lock = readJson(p.lock, null);
  if (!lock) {
    finding(out, 'warning', 'Chưa có harness.lock.json', 'lock');
    return;
  }
  for (const [file, entry] of Object.entries(lock.files ?? {})) {
    const abs = path.join(root, file);
    if (entry.mode === 'managed' && entry.hash && exists(abs) && hashFile(abs) !== entry.hash) {
      finding(out, 'error', `File managed bị sửa tay: ${file}`, 'harness.lock.json');
    }
    if (entry.mode === 'sections' && exists(abs)) {
      for (const marker of sectionMarkers(readText(abs))) {
        if (marker.spec !== lock.specVersion) {
          finding(
            out,
            'error',
            `Vùng marker ${file}#${marker.id} spec=${marker.spec} ≠ lock ${lock.specVersion}`,
            'harness.lock.json',
          );
        }
      }
    }
  }
}

export function auditAbsolutePaths(root, config, out) {
  if (!isGitRepo(root)) return;
  const tracked = git(root, ['ls-files', '-z']).stdout.split('\0').filter(Boolean);
  for (const rel of tracked) {
    if (matchAny(rel, config.exemptions?.absolutePathAllow ?? [])) continue;
    if (!/\.(m?[jt]sx?|cjs|vue|json|md|txt|ya?ml|tpl)$/.test(rel)) continue;
    readText(path.join(root, rel), '')
      .split('\n')
      .forEach((line, i) => {
        if (ABSOLUTE_PATH_RE.test(line) && !pragmaAllows(line, 'G12', config)) {
          finding(out, 'error', `Đường dẫn tuyệt đối trong file theo dõi: ${rel}:${i + 1}`, 'G12');
        }
      });
  }
}

export function audit({ root, config, env = process.env }) {
  const p = projectPaths(root);
  const out = [];
  const tasks = loadFeatureList(root).tasks;
  const caps = readJson(p.capabilities, null);
  auditCommits(root, tasks, out);
  auditNotes(root, caps, out);
  auditLock(root, out);
  auditAbsolutePaths(root, config, out);
  if (config.audit?.enabled || config.governance?.requireImmutableAudit) {
    for (const stream of ['governance-audit', 'sandbox-egress']) {
      const result = verifyAudit(root, { env, stream });
      if (!result.ok) finding(out, 'error', `${stream}: ${result.error}`, 'authenticated audit checkpoint');
    }
  }
  const errors = out.filter((f) => f.level === 'error');
  const lines = [
    `# Auditor report — ${nowIso()}`,
    '',
    `Lỗi: ${errors.length} · Cảnh báo: ${out.length - errors.length}`,
    '',
  ];
  for (const f of out) lines.push(`- [${f.level.toUpperCase()}] ${f.message} _(đối chiếu: ${f.source})_`);
  writeText(p.auditorReport, `${lines.join('\n')}\n`);
  return { ok: errors.length === 0, errors: errors.length, warnings: out.length - errors.length, findings: out };
}
