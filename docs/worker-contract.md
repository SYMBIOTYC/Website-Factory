# Worker contract

`createWorker({ store, handlers, workerId, leaseMs })` is the executable contract in this baseline.

- `store.claimNext(workerId, { leaseMs })` returns one ordered stage job or `null`.
- Each job includes `id`, `runId`, `stage`, `fence`, `leaseExpiresAt`, and a snapshot payload.
- `handlers[stage](payload)` performs the stage and returns a JSON-serializable result.
- On success, the worker calls `completeJob(jobId, workerId, fence, result)`.
- On a handler exception, it calls `failJob(jobId, workerId, fence, error)`.
- The store rejects completion/failure with an expired or stale fencing token.

Handlers must treat retries as at-least-once delivery. External effects need stable idempotency keys and reconciliation for unknown outcomes. This baseline does not yet provide lease heartbeat/renewal; keep stage operations below the lease duration or add a durable heartbeat implementation before running long jobs.

The standalone `npm run worker` intentionally refuses to run because `MemoryRunStore` cannot be shared with another process and no provider handlers are registered.
