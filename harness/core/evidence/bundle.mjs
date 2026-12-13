// Proof-Carrying Evidence Bundle: provenance của một task, JSON chuẩn tắc (khoá sắp xếp) + digest SHA-256.
// Digest gắn vào commit bằng trailer `Harness-Evidence: sha256:<digest>` và lưu ở vault `evidence/`.
import crypto from 'node:crypto';
import { nowIso } from '../util/fsx.mjs';
import { writeArtifact } from '../archiver.mjs';

export const BUNDLE_SCHEMA = 1;

const hex = (text) => crypto.createHash('sha256').update(text).digest('hex');

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * @param {{taskId:string, runId:string, specVersion:string, provider?:object, profile:string, baseCommit:string,
 *   diff:string, files:string[], gates:object[], acceptance?:object, mutation?:object, architecture?:object,
 *   evaluator?:object, approval?:object, arena?:object, attempts:number}} input
 */
export function buildBundle(input) {
  const body = {
    schema: BUNDLE_SCHEMA,
    taskId: input.taskId,
    runId: input.runId,
    specVersion: input.specVersion,
    profile: input.profile,
    provider: input.provider ?? null,
    baseCommit: input.baseCommit,
    diffHash: `sha256:${hex(input.diff ?? '')}`,
    files: [...(input.files ?? [])].sort(),
    gateResults: (input.gates ?? []).map((g) => ({ name: g.name, status: g.status })),
    acceptanceResults: input.acceptance ?? null,
    mutation: input.mutation ?? null,
    architecture: input.architecture ?? null,
    evaluatorVerdict: input.evaluator ?? null,
    approvalRecord: input.approval ?? null,
    ...(input.approvals ? { approvals: input.approvals } : {}),
    ...(input.sandbox ? { sandbox: input.sandbox } : {}),
    ...(input.risk ? { risk: input.risk } : {}),
    ...(input.costEstimateUsd !== undefined ? { costEstimateUsd: input.costEstimateUsd } : {}),
    ...(input.healing ? { healing: input.healing } : {}),
    arena: input.arena ?? null,
    attempts: input.attempts ?? 1,
    createdAt: input.createdAt ?? nowIso(),
  };
  return { ...body, signature: { alg: 'sha256', digest: hex(canonical(body)) } };
}

/** Kiểm digest: bundle bị sửa bất kỳ trường nào → false. */
export function verifyBundle(bundle) {
  if (!bundle?.signature?.digest) return false;
  const { signature, ...body } = bundle;
  return signature.alg === 'sha256' && hex(canonical(body)) === signature.digest;
}

export function evidenceTrailer(bundle) {
  return { 'Harness-Evidence': `sha256:${bundle.signature.digest}` };
}

/** Lưu bundle vào vault (hoặc spool khi vault vắng). */
export function storeBundle(archiveCtx, bundle, document = bundle) {
  const rel = `evidence/${bundle.taskId}-${bundle.runId}.json`;
  return writeArtifact({ ...archiveCtx, append: false }, rel, `${JSON.stringify(document, null, 2)}\n`);
}
