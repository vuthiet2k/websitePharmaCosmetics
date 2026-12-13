// Dữ liệu cho Mission Control: DAG, timeline, hộp duyệt, evidence, telemetry, proposal của một dự án.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, readText, exists } from '../util/fsx.mjs';
import { projectPaths } from '../paths.mjs';
import { loadFeatureList } from '../state.mjs';
import { selectProfile } from '../profiles.mjs';
import { loadConfig } from '../config.mjs';
import { validateDag } from '../orchestrator/dag.mjs';
import { loadActive } from '../orchestrator/worktree.mjs';
import { sessionFiles } from '../rules/session.mjs';
import { diffPatch } from '../verify/git.mjs';
import { verifyEvidence } from '../evidence/attest.mjs';
import { governanceView } from './governance.mjs';
import { locateVaultDir } from '../memory/store.mjs';
import { parseJsonl, queryTelemetry, telemetryStats } from '../memory/telemetry.mjs';
import { parseTransitions } from '../learn/sources.mjs';

export function dagOf(root) {
  const config = loadConfig(root);
  const tasks = loadFeatureList(root).tasks;
  const { order } = validateDag(tasks);
  const level = {};
  for (const id of order) {
    const t = tasks.find((x) => x.id === id);
    level[id] = Math.max(0, ...(t.depends_on ?? []).map((d) => (level[d] ?? 0) + 1));
  }
  return {
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      risk: t.risk,
      attempts: t.attempts ?? 0,
      profile: selectProfile(t, config).name,
      depends_on: t.depends_on ?? [],
      level: level[t.id] ?? 0,
      commit: t.commit ?? null,
      evidence: t.evidence ?? null,
    })),
    edges: tasks.flatMap((t) => (t.depends_on ?? []).map((d) => ({ from: d, to: t.id }))),
  };
}

export function timelineOf(root, limit = 200) {
  const p = projectPaths(root);
  const events = parseJsonl(readText(path.join(p.state, 'run-log.jsonl'), '')).slice(-limit);
  const transitions = parseTransitions(readText(p.transitions, '')).slice(-limit);
  return { events, transitions };
}

/** Diff cho người duyệt: bỏ file trạng thái của harness (.agent/**), giới hạn kích thước. */
export function reviewDiff(patch) {
  return patch
    .split(/^(?=diff --git )/m)
    .filter((chunk) => !/^diff --git a\/\.agent\//.test(chunk))
    .join('')
    .slice(0, 200000);
}

export function approvalsOf(root) {
  const config = loadConfig(root);
  const tasks = loadFeatureList(root).tasks.filter((t) => t.status === 'AWAITING_HUMAN_APPROVAL');
  const transitions = parseTransitions(readText(projectPaths(root).transitions, ''));
  return tasks.map((t) => {
    const wt = loadActive(root, t.id);
    const dir = wt ? sessionFiles(wt.dir).dir : null;
    const last = transitions.filter((x) => x.taskId === t.id && x.to === 'AWAITING_HUMAN_APPROVAL').at(-1);
    const report = dir ? readJson(path.join(dir, 'verify-full.json'), null) : null;
    return {
      id: t.id,
      ...governanceView(root, t, config),
      title: t.title,
      risk: t.risk,
      files: t.files_allowed ?? [],
      reasons: last?.evidence?.reasons ?? last?.evidence?.risk?.reasons ?? [],
      diff: wt ? reviewDiff(diffPatch(wt.dir, wt.base)) : '',
      gates: report ? report.gates.map((g) => ({ name: g.name, status: g.status })) : [],
      evaluator: dir ? readJson(path.join(dir, 'evaluator.json'), null) : null,
      arena:
        wt?.arena?.map((c) => ({ label: c.label, score: c.score, verify: c.verifyStatus, provider: c.provider })) ??
        null,
      provider: wt?.provider ?? null,
    };
  });
}

export function evidenceDir(root, env) {
  const v = locateVaultDir(root, env);
  if (v && exists(path.join(v, 'evidence'))) return path.join(v, 'evidence');
  const project = readJson(projectPaths(root).project, null);
  const spool = project ? path.join(projectPaths(root).spool, project.projectId, 'evidence') : null;
  return spool && exists(spool) ? spool : null;
}

export function evidenceList(root, env) {
  const dir = evidenceDir(root, env);
  if (!dir) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => {
      const document = readJson(path.join(dir, file), null);
      const config = loadConfig(root);
      const checked = verifyEvidence(document, config.evidence?.publicKeys, {
        requireEd25519: config.evidence?.requireSigning,
      });
      const b = checked.bundle;
      return {
        file,
        taskId: b?.taskId,
        profile: b?.profile,
        createdAt: b?.createdAt,
        digest: b?.signature?.digest,
        verified: checked.ok,
        algorithm: checked.algorithm ?? (document?.payloadType ? 'ed25519' : 'sha256'),
      };
    });
}

export function evidenceFile(root, env, file) {
  const dir = evidenceDir(root, env);
  if (!dir || !/^[\w.-]+\.json$/.test(file)) return null;
  const b = readJson(path.join(dir, file), null);
  if (!b) return null;
  const config = loadConfig(root);
  const checked = verifyEvidence(b, config.evidence?.publicKeys, { requireEd25519: config.evidence?.requireSigning });
  return { bundle: checked.bundle ?? b, envelope: b.payloadType ? b : null, verified: checked.ok };
}

export async function telemetryOf(root, env) {
  const rows = await queryTelemetry(root, {}, { env });
  return {
    byProvider: await telemetryStats(root, { by: 'provider' }, { env }),
    byTaskType: await telemetryStats(root, { by: 'taskType' }, { env }),
    totalCost: Number(rows.reduce((s, r) => s + (r.costEstimate ?? 0), 0).toFixed(4)),
    rows: rows.slice(-100),
  };
}

export function proposalsOf(root) {
  const dir = path.join(projectPaths(root).state, 'proposals');
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .map((f) => readJson(path.join(dir, f), null))
    .filter(Boolean);
}
