import test from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseRunStore } from '../src/supabase-run-store.js';

const url = 'https://factory-project.supabase.co';
const key = 's'.repeat(40);
const run = {
  id: '11111111-1111-4111-8111-111111111111',
  request: { name: 'Site', brief: 'Build a site', target: 'preview', metadata: {} },
  state: 'REQUESTED',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  deployedAt: null,
  failedStage: null,
  error: null,
  results: {},
  jobs: []
};

function response(body, status = 200) {
  return new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('createRun uses the atomic RPC and returns the persisted run', async () => {
  const calls = [];
  const store = new SupabaseRunStore({ url, serviceRoleKey: key, fetchImpl: async (input, init) => {
    calls.push({ url: String(input), init });
    if (String(input).endsWith('/rpc/wf_create_run')) return response([{ run_id: run.id }]);
    if (String(input).endsWith('/rpc/wf_get_run')) return response(run);
    throw new Error(`Unexpected URL ${input}`);
  } });

  const created = await store.createRun(run.request, { idempotencyKey: 'site-001' });
  assert.equal(created.id, run.id);
  assert.match(calls[0].url, /\/rest\/v1\/rpc\/wf_create_run$/);
  assert.equal(calls[0].init.headers.apikey, key);
  assert.equal(calls[0].init.headers.authorization, `Bearer ${key}`);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.p_idempotency_key, 'site-001');
  assert.match(body.p_request_hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(body.p_request, run.request);
});

test('createRun maps an atomic idempotency conflict to HTTP 409 semantics', async () => {
  const store = new SupabaseRunStore({ url, serviceRoleKey: key, fetchImpl: async () => response({ code: 'P0001', message: 'IDEMPOTENCY_KEY_REUSED' }, 400) });
  await assert.rejects(() => store.createRun(run.request, { idempotencyKey: 'same-key' }), (error) => error.status === 409 && /idempotency/i.test(error.message));
});

test('claimNext, renewLease, completeJob, and failJob call their atomic RPC contracts', async () => {
  const calls = [];
  const job = { id: '22222222-2222-4222-8222-222222222222', runId: run.id, stage: 'SPECIFY', fence: 1, payload: { request: run.request } };
  const store = new SupabaseRunStore({ url, serviceRoleKey: key, fetchImpl: async (input, init) => {
    calls.push({ url: String(input), body: JSON.parse(init.body) });
    if (String(input).endsWith('/rpc/wf_claim_next_job')) return response(job);
    return response({ ok: true });
  } });

  assert.deepEqual(await store.claimNext('worker-a', { leaseMs: 9000 }), job);
  await store.renewLease(job.id, 'worker-a', job.fence, { leaseMs: 9000 });
  await store.completeJob(job.id, 'worker-a', job.fence, { spec: {} });
  await store.failJob(job.id, 'worker-a', job.fence, new Error('stage failed'));

  assert.deepEqual(calls.map((call) => call.url.split('/').at(-1)), [
    'wf_claim_next_job', 'wf_renew_job_lease', 'wf_complete_job', 'wf_fail_job'
  ]);
  assert.equal(calls[0].body.p_worker_id, 'worker-a');
  assert.equal(calls[1].body.p_lease_ms, 9000);
  assert.deepEqual(calls[2].body.p_result, { spec: {} });
  assert.equal(calls[3].body.p_error, 'stage failed');
});

test('store rejects missing credentials and invalid lease durations', async () => {
  assert.throws(() => new SupabaseRunStore({ url, serviceRoleKey: '' }), /credentials/i);
  const store = new SupabaseRunStore({ url, serviceRoleKey: key, fetchImpl: async () => response(null) });
  await assert.rejects(() => store.claimNext('worker-a', { leaseMs: 999 }), /leaseMs/i);
});


test('rejects plaintext HTTP for remote Supabase hosts before using the service-role key', () => {
  assert.throws(
    () => new SupabaseRunStore({ url: 'http://factory-project.supabase.co', serviceRoleKey: key }),
    /HTTPS/i
  );
});

test('allows plaintext HTTP only for local loopback Supabase development', () => {
  for (const localUrl of [
    'http://localhost:54321',
    'http://127.0.0.1:54321',
    'http://[::1]:54321'
  ]) {
    assert.doesNotThrow(() => new SupabaseRunStore({ url: localUrl, serviceRoleKey: key }));
  }
});
