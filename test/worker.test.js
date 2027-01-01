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
