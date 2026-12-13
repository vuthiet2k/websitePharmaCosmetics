// Local concurrent worker pool driver with bounded concurrency, retries, and optional SQLite persistence.
import { normalizeJob, assertWorkerDriver } from './interface.mjs';

export function createLocalWorkerPool({ maxConcurrency = 4, handlers = {}, store = null } = {}) {
  if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1) throw new Error('Invalid maxConcurrency');
  const jobs = new Map();
  const queue = [];
  let running = 0;
  let closed = false;
  let lastHeartbeat = new Date().toISOString();

  const persist = (record) => {
    jobs.set(record.id, record);
    store?.upsertJob(record);
  };

  const pump = () => {
    while (!closed && running < maxConcurrency && queue.length > 0) {
      const item = queue.shift();
      running += 1;
      runItem(item).finally(() => {
        running -= 1;
        lastHeartbeat = new Date().toISOString();
        pump();
      });
    }
  };

  const runItem = async ({ job, resolve, reject }) => {
    const handler = handlers[job.kind];
    if (!handler) {
      const rec = {
        ...job,
        status: 'FAILED',
        workerId: 'local-pool',
        attempts: 1,
        error: `No handler for ${job.kind}`,
      };
      persist(rec);
      return reject(new Error(rec.error));
    }
    let lastError = null;
    for (let attempt = 1; attempt <= job.maxRetries + 1; attempt += 1) {
      persist({ ...job, status: 'RUNNING', workerId: 'local-pool', attempts: attempt });
      try {
        const result = await handler(job.payload, { jobId: job.id, attempt });
        const rec = { ...job, status: 'COMPLETED', workerId: 'local-pool', attempts: attempt, result, error: null };
        persist(rec);
        return resolve(rec);
      } catch (error) {
        lastError = error.message;
      }
    }
    const failed = { ...job, status: 'FAILED', workerId: 'local-pool', attempts: job.maxRetries + 1, error: lastError };
    persist(failed);
    return reject(new Error(lastError ?? 'Job failed'));
  };

  return assertWorkerDriver({
    name: 'local-pool',
    submit(rawJob) {
      if (closed) return Promise.reject(new Error('Worker pool closed'));
      const job = normalizeJob(rawJob);
      persist({ ...job, status: 'QUEUED', workerId: 'local-pool', attempts: 0 });
      return new Promise((resolve, reject) => {
        queue.push({ job, resolve, reject });
        pump();
      });
    },
    async status(jobId) {
      return jobs.get(jobId) ?? store?.getJob(jobId) ?? null;
    },
    async heartbeat() {
      lastHeartbeat = new Date().toISOString();
      return { ok: !closed, worker: 'local-pool', running, queued: queue.length, at: lastHeartbeat };
    },
    async close() {
      closed = true;
    },
  });
}
