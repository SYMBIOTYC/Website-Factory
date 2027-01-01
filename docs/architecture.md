# Architecture

## Executable foundation

```text
HTTP client
   │ bearer-authenticated API
   ▼
Run coordinator
   │
   ▼
Store contract ────────────────┐
   │                            │
   ├─ MemoryRunStore            └─ SupabaseRunStore
   │   (local/tests only)           │ PostgREST RPC
   │                               ▼
   │                         PostgreSQL transaction
   │                         wf_runs / wf_jobs / wf_idempotency
   │                               │
   └───────────────────────────────┘
                                   ▲
                                   │ same durable store
                              Worker loop
                                   │
                         trusted stage handlers
```

`MemoryRunStore` is process-local and suitable only for local development and deterministic tests. `SupabaseRunStore` is the shared-process adapter. It talks to database RPC functions, not directly to mutable table endpoints, so queue transitions happen inside database transactions. The migration must be applied to a dedicated Website Factory project; no unrelated Supabase project is a valid substitute.

## Durable queue guarantees

- `wf_create_run` creates a run and four ordered jobs in one transaction. The idempotency key and request hash are protected by a unique database key, so concurrent duplicate submissions resolve to one run or a `409` conflict.
- `wf_claim_next_job` uses `FOR UPDATE SKIP LOCKED` to claim one eligible stage without handing the same lease to two workers. A later stage cannot be claimed until all earlier stages have succeeded.
- Claims increment a fencing token. Completion, failure, and lease renewal require the active owner, current fence, and an unexpired lease. A reclaimed job invalidates the older worker.
- Workers renew leases while handlers run. A failed renewal aborts the handler signal and prevents the old worker from marking the reclaimed job as failed or complete.
- Failed runs retry only their failed stage. Successful earlier stages and their results remain intact.

## Pipeline stages

| Stage | Purpose | Success state |
|---|---|---|
| `SPECIFY` | Turn the brief into a structured site specification | `SPECIFIED` |
| `IMPLEMENT` | Produce static-site files, subject to allowlist validation | `BUILT` |
| `VISUAL_QA` | Verify the exact preview visually | `VISUAL_QA` |
| `E2E_QA` | Verify the exact preview through browser journeys | `READY_FOR_RELEASE` |

## Release boundary

`READY_FOR_RELEASE` is not `DEPLOYED`. Production publication needs a separate approval and a separate deployment adapter. No such adapter is implemented.

## Remaining architecture increments

1. Implement trusted stage-handler modules and their strict input/output schemas.
2. Add GitHub branch/commit/draft-PR operations; never write generated content directly to the default branch.
3. Add LLM specification and implementation adapters with stable idempotency keys and reconciliation of unknown provider outcomes.
4. Resolve preview deployments for the exact commit SHA and preview environment.
5. Run Playwright on the exact preview origin; preserve screenshots, console/network evidence, and test results in private object storage.
6. Add operator review, explicit production approval, and an auditable release adapter.
