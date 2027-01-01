# SYMBIOTYC Website Factory

Website Factory is a review-first system for turning a website brief into a specification, a static-site build, a reviewable preview, and QA evidence. Production publication is deliberately separate from generation.

> **Reconstruction baseline 0.2.0.** The previously referenced v0.5.x working tree and ZIP were not present in the available runtime or ChatGPT Library. This repository contains a newly reconstructed, tested foundation based on the retained architecture notes. It is not represented as a byte-for-byte recovery of v0.5.3.

## Workflow contract

`brief → specification → implementation → visual QA → browser E2E → release approval`

The queue models four ordered stages: `SPECIFY`, `IMPLEMENT`, `VISUAL_QA`, and `E2E_QA`. A successful run reaches `READY_FOR_RELEASE`; no worker stage deploys to production.

## Included in this baseline

- Run lifecycle state machine with guarded transitions.
- Local in-memory adapter plus a Supabase/PostgreSQL durable queue adapter using atomic database RPCs.
- Ordered stage claiming with `FOR UPDATE SKIP LOCKED`, expiring/renewable leases, monotonically increasing fencing tokens, exact-stage retries, and database-enforced idempotency.
- Authenticated HTTP API with a bounded request body and consistent JSON errors.
- Static output path/extension/size validation and secret-file rejection.
- Standalone worker loop with lease heartbeats, abort signals on lease loss, and trusted external stage-handler module loading.
- Node.js built-in test suite and GitHub Actions CI.

## Run locally

Requirements: Node.js 22 or newer.

```bash
npm ci
npm run check
```

To start the local API, set a local-only token and explicitly enable the in-memory store:

```bash
WEBSITE_FACTORY_API_TOKEN="replace-with-a-random-value-of-at-least-32-characters" \
WEBSITE_FACTORY_ALLOW_MEMORY_STORE=true \
npm start
```

`GET /health` is public. `/api/*` requires `Authorization: Bearer <token>`.

Create a run:

```bash
curl -X POST http://localhost:8787/api/runs \
  -H "Authorization: Bearer $WEBSITE_FACTORY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: company-homepage-001" \
  -d '{"name":"Company homepage","brief":"Build a concise, accessible company website"}'
```

The local store is process-memory only: all runs disappear when the process exits. Do not put this mode on a public or shared host.

For a dedicated Website Factory Supabase project, set `WEBSITE_FACTORY_SUPABASE_URL` and `WEBSITE_FACTORY_SUPABASE_SERVICE_ROLE_KEY` in the server and worker secret managers. Apply `supabase/migrations/202701010001_website_factory_durable_queue.sql` to that dedicated project first. The migration creates only `wf_*` tables and RPC functions, enables RLS, and grants execution only to `service_role`. Never reuse another product's Supabase project or place the service-role key in a browser/client build.

The standalone `npm run worker` requires the same durable-store credentials and `WEBSITE_FACTORY_HANDLERS_MODULE`, a trusted server-side module exporting handlers for all four stages. The handler module is not part of this baseline yet; this repository provides the queue/worker contract, not production LLM, GitHub, preview-hosting, or browser-QA providers. Long-running handlers receive `{ job, signal }`; they should pass `signal` into cancellable operations and use stable provider idempotency keys.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Public process health |
| POST | `/api/runs` | Create a preview-target run; supports `Idempotency-Key` |
| GET | `/api/runs/{runId}` | Get run and stage state |
| POST | `/api/runs/{runId}/retry` | Requeue only the failed stage |

See [API contract](docs/api.md), [architecture](docs/architecture.md), [security](docs/security.md), and [worker contract](docs/worker-contract.md).

## Explicit production blockers

This reconstruction is not yet a production-ready hosted factory. The Supabase adapter and migration are implemented but have not been applied to a dedicated live project or tested against a live Postgres instance. GitHub branch/PR automation, LLM providers, preview deployments, Playwright visual/E2E runners, private artifact storage, artifact signing, and operator approval remain unimplemented. The memory store is development-only. Do not deploy this baseline as a multi-user production service.

## Development

Use test-first changes. Add a failing test, implement the smallest change, then run `npm run check`. CI runs the same check on pushes and pull requests.
