export function createWorker({ store, handlers, workerId, leaseMs = 60_000 }) {
  if (!store || typeof store.claimNext !== 'function') throw new TypeError('A compatible run store is required');
  if (!handlers || typeof handlers !== 'object') throw new TypeError('Stage handlers are required');
  if (typeof workerId !== 'string' || !workerId.trim()) throw new TypeError('workerId is required');

  return {
    async runOnce() {
      const job = await store.claimNext(workerId, { leaseMs });
      if (!job) return { status: 'idle' };
      const handler = handlers[job.stage];
      if (typeof handler !== 'function') {
        const error = new Error(`No handler registered for stage ${job.stage}`);
        await store.failJob(job.id, workerId, job.fence, error);
        return { status: 'failed', jobId: job.id, stage: job.stage, error: error.message };
      }
      try {
        const result = await handler(job.payload);
        await store.completeJob(job.id, workerId, job.fence, result);
        return { status: 'completed', jobId: job.id, stage: job.stage };
      } catch (error) {
        await store.failJob(job.id, workerId, job.fence, error);
        return { status: 'failed', jobId: job.id, stage: job.stage, error: String(error?.message ?? error) };
      }
    }
  };
}
