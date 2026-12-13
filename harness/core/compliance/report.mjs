// Evidence & log collectors and Markdown renderer for Compliance Audit Packs (ADR-0023).
import fs from 'node:fs';
import path from 'node:path';
import { exists, readJson } from '../util/fsx.mjs';
import { git, isGitRepo } from '../verify/git.mjs';

export function inRange(iso, from, to) {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) || ((!from || ts >= Date.parse(from)) && (!to || ts <= Date.parse(to)));
}

export function collectCommits(root, from, to) {
  if (!isGitRepo(root)) return [];
  const args = ['log', '--format=%H%x1f%cI%x1f%an%x1f%s%x1f%b%x1e'];
  if (from) args.push(`--since=${from}`);
  if (to) args.push(`--until=${to}`);
  const r = git(root, args, { allowFail: true });
  if (r.code !== 0) return [];
  return r.stdout
    .split('\x1e')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha, at, author, subject, body = ''] = entry.split('\x1f');
      return { sha, at, author, subject, attested: /Harness-(Evidence|Run):/i.test(body) };
    });
}

export function collectEvidenceFiles(root, from, to) {
  const dir = path.join(root, '.agent', 'state', 'evidence');
  if (!exists(dir)) return [];
  const items = [];
  for (const name of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const doc = readJson(path.join(dir, name), null);
    if (!doc) continue;
    const createdAt = doc.createdAt ?? null;
    if (createdAt && !inRange(createdAt, from, to)) continue;
    items.push({ name, document: doc });
  }
  return items;
}

export function readJsonl(file, from, to) {
  if (!exists(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((e) => !e.at || inRange(e.at, from, to));
}

export function renderAuditPackReport(manifest) {
  const s = manifest.summary;
  return [
    `# HANESS Compliance Audit Pack (${manifest.pack})`,
    '',
    `- **Period**: ${manifest.from ?? 'inception'} → ${manifest.to ?? manifest.generatedAt}`,
    `- **Generated**: ${manifest.generatedAt}`,
    `- **Signed**: ${manifest.signed ? 'Ed25519 DSSE' : 'SHA-256 manifest digest'}`,
    '',
    '## Executive Summary',
    '',
    '| Control Metric | Value |',
    '| --- | --- |',
    `| Commits in period | ${s.commits} |`,
    `| Attested commits (Harness trailer) | ${s.attestedCommits} |`,
    `| Unattested commits (bypass check) | ${s.unattestedCommits} |`,
    `| Zero-bypass status | ${s.zeroBypassOk ? 'PASS' : 'REVIEW REQUIRED'} |`,
    `| Evidence bundles collected | ${s.evidenceCount} |`,
    `| Approval records | ${s.approvalCount} |`,
    `| Trust store keys (revoked) | ${s.keyCount} (${s.revokedKeys} revoked) |`,
    `| Sandbox egress audit events | ${s.egressEvents} |`,
    `| Governance audit events | ${s.governanceEvents} |`,
    '',
    '## Artifacts',
    '',
    ...manifest.artifacts.map((a) => `- \`${a.path}\` (\`${a.sha256.slice(0, 16)}...\`, ${a.bytes} bytes)`),
    '',
  ].join('\n');
}
