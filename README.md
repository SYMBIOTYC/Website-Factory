# SYMBIOTYC Website Factory

Website Factory is a review-first system for turning a website brief into a specification, a static-site build, a reviewable preview, and QA evidence. Production publication is deliberately separate from generation.

> **Reconstruction baseline 0.1.0.** The previously referenced v0.5.x working tree and ZIP were not present in the available runtime or ChatGPT Library. This repository contains a newly reconstructed, tested foundation based on the retained architecture notes. It is not represented as a byte-for-byte recovery of v0.5.3.

## Workflow contract

`brief → specification → implementation → visual QA → browser E2E → release approval`

The queue models four ordered stages: `SPECIFY`, `IMPLEMENT`, `VISUAL_QA`, and `E2E_QA`. A successful run reaches `READY_FOR_RELEASE`; no worker stage deploys to production.

## Included in this baseline

- Run lifecycle state machine with guarded transitions.
- In-memory queue implementation for local tests and contract development.
- Ordered stage claiming, expiring leases, monotonically increasing fencing tokens, retry of the exact failed stage, and idempotent run creation.
- Authenticated HTTP API with a bounded request body and consistent JSON errors.
- Static output path/extension/size validation and secret-file rejection.
- Injectable worker stage handlers.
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

The local store is process-memory only: all runs disappear when the process exits. Do not put this mode on a public or shared host. The standalone `npm run worker` command intentionally exits with a configuration warning because this baseline has no shared durable queue or provider handlers.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Public process health |
| POST | `/api/runs` | Create a preview-target run; supports `Idempotency-Key` |
| GET | `/api/runs/{runId}` | Get run and stage state |
| POST | `/api/runs/{runId}/retry` | Requeue only the failed stage |

See [API contract](docs/api.md), [architecture](docs/architecture.md), [security](docs/security.md), and [worker contract](docs/worker-contract.md).

## Explicit production blockers

This reconstruction is not a production-ready hosted factory. It currently has no durable Supabase adapter, GitHub branch/PR adapter, LLM provider, preview deployment provider, Playwright visual/E2E runner, private artifact store, artifact signing endpoint, or operator approval UI. The in-memory store is only a development implementation. Do not deploy it as a multi-user service.

## Development

Use test-first changes. Add a failing test, implement the smallest change, then run `npm run check`. CI runs the same check on pushes and pull requests.
