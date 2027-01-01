import { hostname } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PIPELINE_STAGES } from './memory-run-store.js';
import { createConfiguredRunStore } from './store-factory.js';
import { createWorker } from './worker-core.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runWorkerLoop({ worker, pollIntervalMs = 1500, shouldStop = () => false, onResult = () => {} }) {
  if (!worker || typeof worker.runOnce !== 'function') throw new TypeError('A worker instance is required');
  if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 250 || pollIntervalMs > 60_000) throw new RangeError('pollIntervalMs must be between 250 and 60000');
  while (!shouldStop()) {
    const result = await worker.runOnce();
    onResult(result);
    if (result.status === 'idle' && !shouldStop()) await sleep(pollIntervalMs);
  }
}

async function main() {
  const store = createConfiguredRunStore();
  if (store.kind !== 'supabase') throw new Error('The standalone worker requires the shared durable Supabase queue; memory storage is local API-only.');

  const modulePath = process.env.WEBSITE_FACTORY_HANDLERS_MODULE;
  if (!modulePath) throw new Error('WEBSITE_FACTORY_HANDLERS_MODULE must point to a trusted local module exporting all four stage handlers.');
  const imported = await import(pathToFileURL(path.resolve(modulePath)).href);
  const handlers = imported.handlers ?? imported.default;
  if (!handlers || PIPELINE_STAGES.some((stage) => typeof handlers[stage] !== 'function')) {
    throw new Error(`The trusted handlers module must export: ${PIPELINE_STAGES.join(', ')}`);
  }

  const pollIntervalMs = Number(process.env.WEBSITE_FACTORY_WORKER_POLL_MS ?? 1500);
  const leaseMs = Number(process.env.WEBSITE_FACTORY_WORKER_LEASE_MS ?? 60_000);
  const workerId = process.env.WEBSITE_FACTORY_WORKER_ID ?? `${hostname()}-${process.pid}`;
  const worker = createWorker({ store, handlers, workerId, leaseMs });
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdout.write(`Website Factory worker ${workerId} started\n`);
  await runWorkerLoop({
    worker,
    pollIntervalMs,
    shouldStop: () => stopping,
    onResult: (result) => {
      if (result.status !== 'idle') process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  });
  process.stdout.write('Website Factory worker stopped\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
