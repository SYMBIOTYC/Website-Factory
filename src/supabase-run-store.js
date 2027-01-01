import { createHash } from 'node:crypto';

const MIN_LEASE_MS = 1_000;
const MAX_LEASE_MS = 15 * 60_000;

export class SupabaseStoreError extends Error {
  constructor(message, { status = 503, code = 'SUPABASE_ERROR', cause } = {}) {
    super(message, { cause });
    this.name = 'SupabaseStoreError';
    this.status = status;
    this.code = code;
  }
}

function validateLeaseMs(leaseMs) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < MIN_LEASE_MS || leaseMs > MAX_LEASE_MS) {
    throw new RangeError(`leaseMs must be between ${MIN_LEASE_MS} and ${MAX_LEASE_MS}`);
  }
}

function normalizeBaseUrl(value) {
  let parsed;
  try { parsed = new URL(value); }
  catch { throw new TypeError('A valid Supabase URL is required'); }
  const isLoopbackHost = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost)) {
    throw new TypeError('Supabase URL must use HTTPS except for local loopback development');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TypeError('Supabase URL must be an origin without credentials, query, or fragment');
  }
  return parsed.origin;
}

function parseErrorBody(body) {
  if (body && typeof body === 'object') {
    return {
      code: typeof body.code === 'string' ? body.code : undefined,
      message: typeof body.message === 'string' ? body.message : undefined
    };
  }
  return {};
}

export class SupabaseRunStore {
  kind = 'supabase';
  #baseUrl;
  #serviceRoleKey;
  #fetch;
  #timeoutMs;

  constructor({ url, serviceRoleKey, fetchImpl = globalThis.fetch, timeoutMs = 10_000 } = {}) {
    if (typeof url !== 'string' || !url.trim() || typeof serviceRoleKey !== 'string' || serviceRoleKey.length < 32) {
      throw new TypeError('Supabase URL and service-role credentials are required');
    }
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120_000) throw new RangeError('timeoutMs must be between 100 and 120000');
    this.#baseUrl = normalizeBaseUrl(url);
    this.#serviceRoleKey = serviceRoleKey;
    this.#fetch = fetchImpl;
    this.#timeoutMs = timeoutMs;
  }

  async #rpc(name, payload) {
    let response;
    try {
      response = await this.#fetch(`${this.#baseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: {
          apikey: this.#serviceRoleKey,
          authorization: `Bearer ${this.#serviceRoleKey}`,
          'content-type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.#timeoutMs)
      });
    } catch (cause) {
      throw new SupabaseStoreError('Durable queue is temporarily unavailable', { status: 503, code: 'STORE_UNAVAILABLE', cause });
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); }
      catch { data = null; }
    }
    if (!response.ok) {
      const { code, message } = parseErrorBody(data);
      if (code === 'P0001' && message === 'IDEMPOTENCY_KEY_REUSED') {
        throw new SupabaseStoreError('Idempotency key reused with a different payload', { status: 409, code: 'IDEMPOTENCY_CONFLICT' });
      }
      if (code === 'P0001' && message?.startsWith('LEASE_')) {
        throw new SupabaseStoreError('Lease or fencing token is no longer valid', { status: 409, code: 'LEASE_LOST' });
      }
      if (code === 'P0001' && message === 'RUN_NOT_RETRYABLE') {
        throw new SupabaseStoreError('Only failed runs can be retried', { status: 409, code: 'RUN_NOT_RETRYABLE' });
      }
      const status = response.status >= 500 ? 503 : response.status === 401 || response.status === 403 ? 503 : 500;
      throw new SupabaseStoreError('Durable queue operation failed', { status, code: code ?? 'SUPABASE_ERROR' });
    }
    return data;
  }

  async createRun(request, { idempotencyKey } = {}) {
    const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
    const created = await this.#rpc('wf_create_run', {
      p_request: request,
      p_idempotency_key: idempotencyKey ?? null,
      p_request_hash: requestHash
    });
    const row = Array.isArray(created) ? created[0] : created;
    const runId = row?.run_id ?? row?.id;
    if (typeof runId !== 'string') throw new SupabaseStoreError('Durable queue returned an invalid run identifier');
    const run = await this.getRun(runId);
    if (!run) throw new SupabaseStoreError('Created run could not be read back');
    return run;
  }

  async getRun(runId) {
    return this.#rpc('wf_get_run', { p_run_id: runId });
  }

  async claimNext(workerId, { leaseMs = 60_000 } = {}) {
    if (typeof workerId !== 'string' || !workerId.trim()) throw new TypeError('workerId is required');
    validateLeaseMs(leaseMs);
    return this.#rpc('wf_claim_next_job', { p_worker_id: workerId, p_lease_ms: leaseMs });
  }

  async renewLease(jobId, workerId, fence, { leaseMs = 60_000 } = {}) {
    validateLeaseMs(leaseMs);
    return this.#rpc('wf_renew_job_lease', {
      p_job_id: jobId,
      p_worker_id: workerId,
      p_fence: fence,
      p_lease_ms: leaseMs
    });
  }

  async completeJob(jobId, workerId, fence, result = {}) {
    return this.#rpc('wf_complete_job', {
      p_job_id: jobId,
      p_worker_id: workerId,
      p_fence: fence,
      p_result: result ?? {}
    });
  }

  async failJob(jobId, workerId, fence, error) {
    const message = String(error?.message ?? error ?? 'Unknown worker error').slice(0, 2_000);
    return this.#rpc('wf_fail_job', {
      p_job_id: jobId,
      p_worker_id: workerId,
      p_fence: fence,
      p_error: message
    });
  }

  async retryRun(runId) {
    return this.#rpc('wf_retry_run', { p_run_id: runId });
  }
}
