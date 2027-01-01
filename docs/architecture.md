# Architecture

## Current executable foundation

```text
HTTP client
   │ bearer-authenticated API
   ▼
Run coordinator ──► Run store ──► Ordered jobs
                                  │
                                  ▼
                              Worker core
                                  │
                       injected stage handlers
                                  │
                         stage result / error
```

The current store is `MemoryRunStore`. It is intentionally process-local and suitable only for local development and deterministic tests. It is not a durable queue and must not be shared between separate API and worker processes.

## Pipeline stages

| Stage | Purpose | Success state |
|---|---|---|
| `SPECIFY` | Turn the brief into a structured site specification | `SPECIFIED` |
| `IMPLEMENT` | Produce static-site files, subject to allowlist validation | `BUILT` |
| `VISUAL_QA` | Verify the exact preview visually | `VISUAL_QA` |
| `E2E_QA` | Verify the exact preview through browser journeys | `READY_FOR_RELEASE` |

A downstream stage is claimable only after every prior stage has succeeded. Expired leases can be reclaimed with a higher fencing token. Old workers cannot complete or fail a reclaimed job using a stale token.

## Release boundary

`READY_FOR_RELEASE` is not `DEPLOYED`. Production publication needs a separate approval and a separate deployment adapter. No such adapter is implemented in this baseline.

## Required next architecture increments

1. Replace `MemoryRunStore` with a durable PostgreSQL/Supabase store using atomic claims, lease expiry, heartbeat, and fencing.
2. Add GitHub branch/commit/draft-PR operations; never write generated content directly to the default branch.
3. Add LLM specification and implementation adapters with strict output schemas.
4. Resolve preview deployments for the exact commit SHA and preview environment.
5. Run Playwright on the exact preview origin; preserve screenshots, console/network evidence, and test results in private object storage.
6. Add operator review, explicit production approval, and an auditable release adapter.
