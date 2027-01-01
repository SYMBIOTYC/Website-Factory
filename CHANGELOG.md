# Changelog

## 0.2.0 — 2027-01-01

- Added a Supabase/PostgreSQL durable queue adapter using PostgREST RPC calls.
- Added the dedicated-project SQL migration for run, job, and idempotency tables plus atomic create/claim/renew/complete/fail/retry operations.
- Added row-level security, service-role-only database function grants, atomic `SKIP LOCKED` claims, fencing checks, and cross-process idempotency.
- Added lease heartbeat and abort-signal propagation to long-running worker handlers.
- Added environment-based store selection and a standalone durable worker loop requiring a trusted four-stage handler module.
- Added adapter, store-selection, lease-renewal, and worker lease-loss tests.
- The migration has not been applied to a live project; no SYMBIOTYC-specific Supabase project is configured in this repository.

## 0.1.0 — 2027-01-01

Reconstructed foundation, not a restoration of the previously referenced v0.5.x binary/source tree.

- Added guarded run state machine and four-stage queue contract.
- Added in-memory run store with idempotency, ordered claims, expiring leases, fencing tokens, failure tracking, and exact-stage retries.
- Added authenticated HTTP API and bounded JSON input handling.
- Added generated-file validation for path traversal, hidden files, secrets, unsupported extensions, duplicates, and file-size limits.
- Added injectable worker core and explicit fail-closed standalone worker behavior.
- Added API, store, validation, worker, and HTTP server tests.
