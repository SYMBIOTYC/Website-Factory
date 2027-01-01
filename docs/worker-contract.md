# Worker contract

`createWorker({ store, handlers, workerId, leaseMs })` is the executable worker contract. The store must implement `claimNext`, `renewLease`, `completeJob`, and `failJob`.

- `store.claimNext(workerId, { leaseMs })` returns one ordered stage job or `null`. Each job includes `id`, `runId`, `stage`, `attempts`, `fence`, `leaseOwner`, `leaseExpiresAt`, and a snapshot payload.
- `handlers[stage](payload, { job, signal })` performs the stage and returns a JSON-serializable result. The `signal` is aborted when the store cannot renew the lease. Handlers should pass it to cancellable provider/network operations.
- While a handler runs, the worker renews its lease every third of the configured lease duration (minimum interval 250 ms).
- On success, the worker calls `completeJob(jobId, workerId, fence, result)`. On a handler exception, it calls `failJob(jobId, workerId, fence, error)` only while it still owns the lease.
- If a lease expires or is reclaimed, the worker returns `lease-lost`; it must not overwrite the new owner's state. Fencing tokens reject stale completions and failures.

Handlers must treat delivery as at-least-once. Provider effects need stable idempotency keys and reconciliation for unknown outcomes. Do not execute generated website code or user-provided build scripts inside the privileged worker. Run generated output in an isolated build/preview environment.

## Standalone process

`npm run worker` selects the configured durable store and requires `WEBSITE_FACTORY_HANDLERS_MODULE`, a trusted local module exporting `handlers` (or a default export) with `SPECIFY`, `IMPLEMENT`, `VISUAL_QA`, and `E2E_QA` functions. The API and worker must use the same dedicated Supabase project. The memory store is intentionally rejected by the standalone worker because it cannot be shared across processes.
