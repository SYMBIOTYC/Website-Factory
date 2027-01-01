import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRunStore } from '../src/memory-run-store.js';
import { createRun } from '../src/coordinator.js';

const input = { name: 'Site', brief: 'A concise company website', target: 'preview' };

test('createRun is idempotent for the same key and payload', async () => {
  const store = new MemoryRunStore();
  const first = await createRun(store, input, { idempotencyKey: 'brief-001' });
  const second = await createRun(store, input, { idempotencyKey: 'brief-001' });
  assert.equal(first.id, second.id);
});

test('createRun rejects reuse of an idempotency key with a different payload', async () => {
  const store = new MemoryRunStore();
  await createRun(store, input, { idempotencyKey: 'brief-002' });
  await assert.rejects(() => createRun(store, { ...input, brief: 'Different brief' }, { idempotencyKey: 'brief-002' }), /idempotency/i);
});

test('jobs are claimed in stage order and carry their run snapshot', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, input);
  const job = await store.claimNext('worker-a', { now: 1000, leaseMs: 5000 });
  assert.equal(job.runId, run.id);
  assert.equal(job.stage, 'SPECIFY');
  assert.equal(job.payload.run.id, run.id);
});

test('lease expiry permits reclaim and fences stale workers', async () => {
  const store = new MemoryRunStore();
  await createRun(store, input);
  const first = await store.claimNext('worker-a', { now: 1000, leaseMs: 1000 });
  const second = await store.claimNext('worker-b', { now: 2200, leaseMs: 1000 });
  assert.ok(second.fence > first.fence);
  await assert.rejects(() => store.completeJob(first.id, 'worker-a', first.fence, {}), /lease|fence/i);
});

test('completing each stage unlocks the next stage and never auto-deploys', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, input);
  const stages = ['SPECIFY', 'IMPLEMENT', 'VISUAL_QA', 'E2E_QA'];
  for (const stage of stages) {
    const job = await store.claimNext('worker', { now: Date.now(), leaseMs: 60000 });
    assert.equal(job.stage, stage);
    await store.completeJob(job.id, 'worker', job.fence, { stage, artifacts: [] });
  }
  const finished = await store.getRun(run.id);
  assert.equal(finished.state, 'READY_FOR_RELEASE');
  assert.equal(finished.deployedAt, null);
  assert.equal(await store.claimNext('worker'), null);
});

test('failed stage can be retried without replaying earlier successful stages', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, input);
  const specify = await store.claimNext('w', { leaseMs: 60000 });
  await store.completeJob(specify.id, 'w', specify.fence, {});
  const implement = await store.claimNext('w', { leaseMs: 60000 });
  await store.failJob(implement.id, 'w', implement.fence, new Error('build failed'));
  await store.retryRun(run.id);
  const retry = await store.claimNext('w', { leaseMs: 60000 });
  assert.equal(retry.stage, 'IMPLEMENT');
});

test('concurrent claim attempts cannot lease the same stage twice', async () => {
  const store = new MemoryRunStore();
  await createRun(store, input);
  const [first, second] = await Promise.all([
    store.claimNext('worker-a', { leaseMs: 5000 }),
    store.claimNext('worker-b', { leaseMs: 5000 })
  ]);
  assert.equal(first.stage, 'SPECIFY');
  assert.equal(second, null);
});

test('retry is rejected for runs that have not failed', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, input);
  await assert.rejects(() => store.retryRun(run.id), /failed runs/i);
});

test('lease can be renewed without changing the fencing token', async () => {
  const store = new MemoryRunStore();
  await createRun(store, input);
  const job = await store.claimNext('worker-a', { now: 1000, leaseMs: 1000 });
  const renewed = await store.renewLease(job.id, 'worker-a', job.fence, { now: 1500, leaseMs: 5000 });
  assert.equal(renewed.fence, job.fence);
  assert.equal(renewed.leaseExpiresAt, 6500);
  assert.doesNotReject(() => store.completeJob(job.id, 'worker-a', job.fence, {}, { now: 6000 }));
});
