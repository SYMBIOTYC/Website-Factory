const leaseLostResult = (job, error) => ({
  status: 'lease-lost',
  jobId: job.id,
  stage: job.stage,
  error: String(error?.message ?? error ?? 'Lease lost')
});

export function createWorker({ store, handlers, workerId, leaseMs = 60_000 }) {
  if (!store || typeof store.claimNext !== 'function' || typeof store.renewLease !== 'function') throw new TypeError('A compatible durable run store with lease renewal is required');
  if (!handlers || typeof handlers !== 'object') throw new TypeError('Stage handlers are required');
  if (typeof workerId !== 'string' || !workerId.trim()) throw new TypeError('workerId is required');
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 15 * 60_000) throw new RangeError('leaseMs must be between 1000 and 900000');

  return {
    async runOnce() {
      const job = await store.claimNext(workerId, { leaseMs });
      if (!job) return { status: 'idle' };
      const handler = handlers[job.stage];
      if (typeof handler !== 'function') {
        const error = new Error(`No handler registered for stage ${job.stage}`);
        try {
          await store.failJob(job.id, workerId, job.fence, error);
          return { status: 'failed', jobId: job.id, stage: job.stage, error: error.message };
        } catch (leaseError) {
          return leaseLostResult(job, leaseError);
        }
      }

      const controller = new AbortController();
      let heartbeatError = null;
      let heartbeatInFlight = null;
      const heartbeat = setInterval(() => {
        if (heartbeatInFlight || heartbeatError) return;
        heartbeatInFlight = store.renewLease(job.id, workerId, job.fence, { leaseMs })
          .catch((error) => {
            heartbeatError = error;
            controller.abort(error);
          })
          .finally(() => { heartbeatInFlight = null; });
      }, Math.max(250, Math.floor(leaseMs / 3)));
      heartbeat.unref?.();

      const stopHeartbeat = async () => {
        clearInterval(heartbeat);
        if (heartbeatInFlight) await heartbeatInFlight;
      };

      try {
        const result = await handler(job.payload, { job, signal: controller.signal });
        await stopHeartbeat();
        if (heartbeatError) return leaseLostResult(job, heartbeatError);
        await store.completeJob(job.id, workerId, job.fence, result);
        return { status: 'completed', jobId: job.id, stage: job.stage };
      } catch (error) {
        await stopHeartbeat();
        if (heartbeatError) return leaseLostResult(job, heartbeatError);
        try {
          await store.failJob(job.id, workerId, job.fence, error);
          return { status: 'failed', jobId: job.id, stage: job.stage, error: String(error?.message ?? error) };
        } catch (leaseError) {
          return leaseLostResult(job, leaseError);
        }
      }
    }
  };
}
