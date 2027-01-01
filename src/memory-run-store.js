import { createHash, randomUUID } from 'node:crypto';
import { assertTransition } from './run-state.js';

export const PIPELINE_STAGES = Object.freeze(['SPECIFY', 'IMPLEMENT', 'VISUAL_QA', 'E2E_QA']);
const STAGE_ACTIVE_STATE = Object.freeze({ SPECIFY: 'REQUESTED', IMPLEMENT: 'IMPLEMENTING', VISUAL_QA: 'VISUAL_QA', E2E_QA: 'E2E_QA' });
const STAGE_DONE_STATE = Object.freeze({ SPECIFY: 'SPECIFIED', IMPLEMENT: 'BUILT', VISUAL_QA: 'VISUAL_QA', E2E_QA: 'READY_FOR_RELEASE' });

const clone = (value) => structuredClone(value);
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export class MemoryRunStore {
  kind = 'memory';
  #runs = new Map();
  #jobs = new Map();
  #jobsByRun = new Map();
  #idempotency = new Map();

  async createRun(request, { idempotencyKey } = {}) {
    const requestHash = digest(request);
    if (idempotencyKey) {
      const existing = this.#idempotency.get(idempotencyKey);
      if (existing) {
        if (existing.requestHash !== requestHash) throw new Error('Idempotency key reused with a different payload');
        return clone(this.#runs.get(existing.runId));
      }
    }

    const now = new Date().toISOString();
    const run = {
      id: randomUUID(),
      request: clone(request),
      state: 'REQUESTED',
      createdAt: now,
      updatedAt: now,
      deployedAt: null,
      failedStage: null,
      error: null,
      results: {}
    };
    this.#runs.set(run.id, run);
    this.#jobsByRun.set(run.id, []);
    for (const stage of PIPELINE_STAGES) {
      const job = { id: randomUUID(), runId: run.id, stage, status: 'QUEUED', attempts: 0, fence: 0, leaseOwner: null, leaseExpiresAt: null, stateBeforeStage: null, result: null, error: null, createdAt: now };
      this.#jobs.set(job.id, job);
      this.#jobsByRun.get(run.id).push(job.id);
    }
    if (idempotencyKey) this.#idempotency.set(idempotencyKey, { requestHash, runId: run.id });
    return clone(run);
  }

  async getRun(runId) {
    const run = this.#runs.get(runId);
    if (!run) return null;
    return clone({ ...run, jobs: (this.#jobsByRun.get(runId) ?? []).map((id) => this.#jobs.get(id)) });
  }

  async claimNext(workerId, { now = Date.now(), leaseMs = 60_000 } = {}) {
    if (typeof workerId !== 'string' || !workerId.trim()) throw new TypeError('workerId is required');
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 15 * 60_000) throw new RangeError('leaseMs must be between 1000 and 900000');

    for (const run of this.#runs.values()) {
      if (run.state === 'FAILED' || run.state === 'READY_FOR_RELEASE' || run.state === 'DEPLOYED') continue;
      const jobIds = this.#jobsByRun.get(run.id) ?? [];
      const jobs = jobIds.map((id) => this.#jobs.get(id));
      for (let index = 0; index < jobs.length; index += 1) {
        const job = jobs[index];
        if (job.status === 'LEASED' && job.leaseExpiresAt <= now) {
          job.status = 'QUEUED';
          job.leaseOwner = null;
          job.leaseExpiresAt = null;
        }
        if (job.status === 'SUCCEEDED') continue;
        if (job.status !== 'QUEUED') break;
        if (jobs.slice(0, index).some((previous) => previous.status !== 'SUCCEEDED')) break;

        job.status = 'LEASED';
        job.attempts += 1;
        job.fence += 1;
        job.leaseOwner = workerId;
        job.leaseExpiresAt = now + leaseMs;
        job.stateBeforeStage = run.state;
        const activeState = STAGE_ACTIVE_STATE[job.stage];
        if (activeState !== run.state) {
          assertTransition(run.state, activeState);
          run.state = activeState;
        }
        run.updatedAt = new Date(now).toISOString();
        return clone({
          id: job.id,
          runId: run.id,
          stage: job.stage,
          attempts: job.attempts,
          fence: job.fence,
          leaseOwner: job.leaseOwner,
          leaseExpiresAt: job.leaseExpiresAt,
          payload: {
            request: run.request,
            run: { id: run.id, state: run.state, request: run.request, results: run.results },
            previousResults: run.results
          }
        });
      }
    }
    return null;
  }

  #leasedJob(jobId, workerId, fence, now) {
    const job = this.#jobs.get(jobId);
    if (!job) throw new Error('Job not found');
    if (job.status !== 'LEASED' || job.leaseOwner !== workerId || job.fence !== fence || job.leaseExpiresAt <= now) {
      throw new Error('Lease or fencing token is no longer valid');
    }
    return job;
  }

  async renewLease(jobId, workerId, fence, { now = Date.now(), leaseMs = 60_000 } = {}) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 15 * 60_000) throw new RangeError('leaseMs must be between 1000 and 900000');
    const job = this.#leasedJob(jobId, workerId, fence, now);
    job.leaseExpiresAt = now + leaseMs;
    return clone({ id: job.id, runId: job.runId, fence: job.fence, leaseOwner: job.leaseOwner, leaseExpiresAt: job.leaseExpiresAt });
  }

  async completeJob(jobId, workerId, fence, result, { now = Date.now() } = {}) {
    const job = this.#leasedJob(jobId, workerId, fence, now);
    const run = this.#runs.get(job.runId);
    job.status = 'SUCCEEDED';
    job.result = clone(result ?? {});
    job.leaseOwner = null;
    job.leaseExpiresAt = null;
    run.results[job.stage] = job.result;
    const nextState = STAGE_DONE_STATE[job.stage];
    if (nextState !== run.state) assertTransition(run.state, nextState);
    run.state = nextState;
    run.updatedAt = new Date(now).toISOString();
    return this.getRun(run.id);
  }

  async failJob(jobId, workerId, fence, error, { now = Date.now() } = {}) {
    const job = this.#leasedJob(jobId, workerId, fence, now);
    const run = this.#runs.get(job.runId);
    job.status = 'FAILED';
    job.error = String(error?.message ?? error ?? 'Unknown worker error').slice(0, 2000);
    job.leaseOwner = null;
    job.leaseExpiresAt = null;
    run.failedStage = job.stage;
    run.error = job.error;
    assertTransition(run.state, 'FAILED');
    run.state = 'FAILED';
    run.updatedAt = new Date(now).toISOString();
    return this.getRun(run.id);
  }

  async retryRun(runId) {
    const run = this.#runs.get(runId);
    if (!run) return null;
    if (run.state !== 'FAILED' || !run.failedStage) throw new Error('Only failed runs can be retried');
    const jobs = this.#jobsByRun.get(runId).map((id) => this.#jobs.get(id));
    const failed = jobs.find((job) => job.stage === run.failedStage);
    if (!failed || failed.status !== 'FAILED') throw new Error('Failed stage is not retryable');
    failed.status = 'QUEUED';
    failed.error = null;
    run.state = failed.stateBeforeStage ?? 'REQUESTED';
    run.failedStage = null;
    run.error = null;
    run.updatedAt = new Date().toISOString();
    return this.getRun(runId);
  }
}
