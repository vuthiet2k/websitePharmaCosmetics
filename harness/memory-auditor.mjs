// memory-auditor.mjs — kiểm sức khoẻ bộ nhớ: progress.txt, decisions.md, feature_list, vault (docs/09).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectContext, resolveVault, readJson } from './paths.mjs';

const MAX_DIGEST = 60;
const MAX_RECENT = 5;

export function auditProgress(text) {
  const issues = [];
  const digest = text.split('# RECENT')[0].split('\n').filter((l) => /^S-\d+ \|/.test(l));
  const entries = text.match(/^## S-\d+ \|/gm) ?? [];
  if (digest.length > MAX_DIGEST) issues.push(`DIGEST ${digest.length} > ${MAX_DIGEST} dòng`);
  if (entries.length > MAX_RECENT) issues.push(`RECENT ${entries.length} > ${MAX_RECENT} entry — cần archive`);
  const blocks = text.split(/^## /m).slice(1);
  blocks.forEach((b) => {
    const missing = ['Summary:', 'Files:', 'Gotchas:', 'Next:'].filter((k) => !b.includes(k));
    if (missing.length) issues.push(`${b.split('\n')[0].slice(0, 40)} thiếu ${missing.join(', ')}`);
  });
  return { entries: entries.length, digest: digest.length, issues };
}

export function auditDecisions(text) {
  const hasActive = /^## Active/m.test(text);
  return { hasActive, issues: hasActive ? [] : ['decisions.md thiếu ## Active'] };
}

export function auditFeatures(json) {
  const tasks = json?.tasks ?? [];
  const ids = tasks.map((t) => t.id);
  const issues = ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `trùng id ${id}`);
  tasks.filter((t) => !t.files_allowed?.length).forEach((t) => issues.push(`${t.id} thiếu files_allowed`));
  return { tasks: tasks.length, issues };
}

export function auditProject(root, vault) {
  const read = (f) => {
    try {
      return fs.readFileSync(path.join(root, f), 'utf8');
    } catch {
      return null;
    }
  };
  const progress = read('.agent/progress.txt');
  const decisions = read('.agent/decisions.md');
  const report = {
    progress: progress === null ? { issues: ['thiếu progress.txt'] } : auditProgress(progress),
    decisions: decisions === null ? { issues: ['thiếu decisions.md'] } : auditDecisions(decisions),
    features: auditFeatures(readJson(path.join(root, '.agent', 'feature_list.json'))),
    vault: { root: vault.root ? 'found' : null, source: vault.source, issues: vault.root ? [] : ['vault vắng — spool'] }
  };
  const all = Object.values(report).flatMap((r) => r.issues);
  return { status: all.length ? 'WARN' : 'OK', issueCount: all.length, ...report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = projectContext();
  const res = ctx.root ? auditProject(ctx.root, resolveVault(ctx)) : { status: 'FAIL', error: 'chưa init' };
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  process.exitCode = res.status === 'FAIL' ? 1 : 0;
}
