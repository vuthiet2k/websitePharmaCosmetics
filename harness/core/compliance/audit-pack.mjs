// 1-click Compliance Audit Export & 100% offline verification (ADR-0023).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exists, readJson, writeJson, writeText, nowIso } from '../util/fsx.mjs';
import { loadConfig } from '../config.mjs';
import { loadFeatureList } from '../state.mjs';
import { sessionFiles } from '../rules/session.mjs';
import { listKeys } from '../evidence/keys.mjs';
import { signEnvelope, verifyEnvelope, verifyEvidence } from '../evidence/attest.mjs';
import { canonical } from '../evidence/bundle.mjs';
import { collectCommits, collectEvidenceFiles, readJsonl, renderAuditPackReport } from './report.mjs';

export const AUDIT_PACK_PAYLOAD = 'application/vnd.haness.audit-pack+json';
const PACKS = new Set(['soc2-audit', 'pci-dss', 'fintech-strict']);
const sha256Buf = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function createAuditPack({
  root,
  from = null,
  to = null,
  pack = 'soc2-audit',
  outDir,
  signer = null,
  trustStore = null,
} = {}) {
  if (!PACKS.has(pack)) throw new Error(`Unsupported compliance pack: ${pack}`);
  const config = loadConfig(root);
  const resolvedKeys = trustStore ?? config.evidence?.publicKeys ?? {};
  const commits = collectCommits(root, from, to);
  const evidence = collectEvidenceFiles(root, from, to);
  const tasks = exists(path.join(root, '.agent', 'feature_list.json')) ? loadFeatureList(root).tasks : [];
  const approvals = tasks.flatMap((t) => (t.approvals ?? []).map((a) => ({ taskId: t.id, ...a })));
  const egress = readJsonl(path.join(root, '.agent', 'state', 'sandbox-egress.jsonl'), from, to);
  const governance = readJsonl(path.join(root, '.agent', 'state', 'governance-audit.jsonl'), from, to);
  const verifyReport = readJson(path.join(sessionFiles(root).dir, 'verify-full.json'), null);
  const keys = listKeys(resolvedKeys, config.evidence?.signingKeyId ?? null);

  fs.mkdirSync(path.join(outDir, 'artifacts'), { recursive: true });
  const filesToWrite = {
    'artifacts/commits.json': commits,
    'artifacts/evidence.json': evidence,
    'artifacts/approvals.json': approvals,
    'artifacts/trust-store.json': { keys, raw: resolvedKeys },
    'artifacts/egress-audit.json': egress,
    'artifacts/governance-audit.json': governance,
    'artifacts/security-verify.json': verifyReport ?? { status: 'NOT_RUN' },
  };
  const artifacts = [];
  for (const [rel, data] of Object.entries(filesToWrite)) {
    const full = path.join(outDir, rel);
    const content = `${JSON.stringify(data, null, 2)}\n`;
    fs.writeFileSync(full, content, 'utf8');
    const buf = Buffer.from(content, 'utf8');
    artifacts.push({ path: rel, sha256: sha256Buf(buf), bytes: buf.length });
  }

  const attestedCommits = commits.filter((c) => c.attested).length;
  const unattestedCommits = commits.length - attestedCommits;
  const generatedAt = nowIso();
  const manifest = {
    schema: 1,
    pack,
    from,
    to,
    generatedAt,
    signed: Boolean(signer),
    summary: {
      commits: commits.length,
      attestedCommits,
      unattestedCommits,
      zeroBypassOk: unattestedCommits === 0,
      evidenceCount: evidence.length,
      approvalCount: approvals.length,
      keyCount: keys.length,
      revokedKeys: keys.filter((k) => k.status === 'revoked').length,
      egressEvents: egress.length,
      governanceEvents: governance.length,
    },
    artifacts,
  };
  const finalManifest = { ...manifest, digest: `sha256:${sha256Buf(Buffer.from(canonical(manifest), 'utf8'))}` };
  writeJson(path.join(outDir, 'manifest.json'), finalManifest);
  if (signer)
    writeJson(
      path.join(outDir, 'manifest.dsse.json'),
      signEnvelope(AUDIT_PACK_PAYLOAD, { ...finalManifest, signedAt: generatedAt }, signer),
    );
  writeText(path.join(outDir, 'REPORT.md'), renderAuditPackReport(finalManifest));
  return { ok: true, outDir, manifest: finalManifest, signed: Boolean(signer) };
}

export function verifyAuditPack({
  dir,
  trustStore = {},
  requireSignature = false,
  allowUnattestedCommits = true,
} = {}) {
  const errors = [];
  const warnings = [];
  const manifestPath = path.join(dir, 'manifest.json');
  if (!exists(manifestPath)) return { ok: false, errors: ['Missing manifest.json'], warnings, verifiedFiles: 0 };
  const manifest = readJson(manifestPath);
  const { digest, ...body } = manifest;
  const expectedDigest = `sha256:${sha256Buf(Buffer.from(canonical(body), 'utf8'))}`;
  if (digest !== expectedDigest) errors.push('Manifest SHA-256 digest mismatch (tampered)');

  let signature = { verified: false, keyId: null };
  const dssePath = path.join(dir, 'manifest.dsse.json');
  if (exists(dssePath)) {
    const env = readJson(dssePath);
    const checked = verifyEnvelope(env, trustStore, AUDIT_PACK_PAYLOAD, { signedAt: manifest.generatedAt });
    if (!checked.ok) {
      errors.push(`DSSE manifest signature invalid: ${checked.error}`);
    } else {
      const { signedAt: _s, ...signedManifest } = checked.value;
      if (canonical(signedManifest) !== canonical(manifest)) {
        errors.push('DSSE signed manifest does not match manifest.json');
      } else {
        signature = { verified: true, keyId: checked.keyId, keyStatus: checked.keyStatus };
      }
    }
  } else if (requireSignature || manifest.signed) {
    errors.push('Missing manifest.dsse.json signature');
  }

  let verifiedFiles = 0;
  for (const item of manifest.artifacts ?? []) {
    const full = path.join(dir, item.path);
    if (!exists(full)) {
      errors.push(`Missing artifact: ${item.path}`);
      continue;
    }
    const buf = fs.readFileSync(full);
    if (sha256Buf(buf) !== item.sha256 || buf.length !== item.bytes) {
      errors.push(`Tampered artifact: ${item.path}`);
      continue;
    }
    verifiedFiles += 1;
  }

  const evidencePath = path.join(dir, 'artifacts/evidence.json');
  if (exists(evidencePath) && Object.keys(trustStore).length) {
    for (const entry of readJson(evidencePath, [])) {
      const res = verifyEvidence(entry.document, trustStore);
      if (!res.ok) errors.push(`Invalid evidence bundle ${entry.name}: ${res.error ?? 'verification failed'}`);
    }
  }

  if (manifest.summary?.unattestedCommits > 0) {
    const msg = `${manifest.summary.unattestedCommits} unattested commit(s) outside HANESS workflow`;
    if (allowUnattestedCommits) warnings.push(msg);
    else errors.push(msg);
  }

  return { ok: errors.length === 0, errors, warnings, verifiedFiles, signature, summary: manifest.summary };
}
