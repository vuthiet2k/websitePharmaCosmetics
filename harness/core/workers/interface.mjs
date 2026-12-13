// Unified worker driver contract for DAG tasks, mutation suites, and Arena candidates (ADR-0022).
import crypto from 'node:crypto';

export const JOB_KINDS = new Set(['dag-task', 'mutation', 'arena-candidate', 'heal-incident']);

export function normalizeJob(job) {
  if (!job || typeof job !== 'object') throw new Error('Worker job must be an object');
  if (!JOB_KINDS.has(job.kind)) throw new Error(`Unsupported worker job kind: ${job.kind}`);
  return {
    id: job.id ?? `JOB-${crypto.randomUUID().slice(0, 12)}`,
    kind: job.kind,
    payload: job.payload ?? {},
    timeoutMs: job.timeoutMs ?? 60000,
    maxRetries: job.maxRetries ?? 2,
  };
}

export function assertWorkerDriver(driver) {
  for (const fn of ['submit', 'status', 'heartbeat', 'close']) {
    if (typeof driver?.[fn] !== 'function') throw new Error(`Worker driver missing ${fn}()`);
  }
  if (typeof driver.name !== 'string' || !driver.name) throw new Error('Worker driver missing name');
  return driver;
}
