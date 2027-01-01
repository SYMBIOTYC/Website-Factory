import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRunStore } from '../src/memory-run-store.js';
import { createRun } from '../src/coordinator.js';
import { createWorker } from '../src/worker-core.js';

test('worker executes one available stage and commits its result', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, { name: 'Site', brief: 'Make a site' });
  const worker = createWorker({ store, workerId: 'worker-a', handlers: { SPECIFY: async ({ request }) => ({ spec: { title: request.name } }) } });
  assert.equal((await worker.runOnce()).status, 'completed');
  assert.equal((await store.getRun(run.id)).state, 'SPECIFIED');
});

test('worker records handler failures and stops the run', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, { name: 'Site', brief: 'Make a site' });
  const worker = createWorker({ store, workerId: 'worker-a', handlers: { SPECIFY: async () => { throw new Error('LLM unavailable'); } } });
  assert.equal((await worker.runOnce()).status, 'failed');
  const result = await store.getRun(run.id);
  assert.equal(result.state, 'FAILED');
  assert.equal(result.error, 'LLM unavailable');
});

test('worker returns idle when no runnable jobs exist', async () => {
  const store = new MemoryRunStore();
  const worker = createWorker({ store, workerId: 'worker-a', handlers: {} });
  assert.deepEqual(await worker.runOnce(), { status: 'idle' });
});

test('worker renews a long-running stage lease and passes an abort signal to the handler', async () => {
  const store = new MemoryRunStore();
  await createRun(store, { name: 'Site', brief: 'Make a site' });
  let signal;
  const worker = createWorker({
    store,
    workerId: 'worker-a',
    leaseMs: 1000,
    handlers: {
      SPECIFY: async (_payload, context) => {
        signal = context.signal;
        await new Promise((resolve) => setTimeout(resolve, 450));
        return { spec: { title: 'Site' } };
      }
    }
  });
  assert.equal((await worker.runOnce()).status, 'completed');
  assert.equal(signal instanceof AbortSignal, true);
});

test('worker reports lease loss and does not mark a reclaimed job as failed', async () => {
  const store = new MemoryRunStore();
  const run = await createRun(store, { name: 'Site', brief: 'Make a site' });
  store.renewLease = async () => { throw new Error('lease expired'); };
  const worker = createWorker({
    store,
    workerId: 'worker-a',
    leaseMs: 1000,
    handlers: {
      SPECIFY: async (_payload, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        setTimeout(() => resolve({ spec: {} }), 2000);
      })
    }
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'lease-lost');
  assert.equal((await store.getRun(run.id)).state, 'REQUESTED');
});
