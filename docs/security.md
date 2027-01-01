# Security boundaries

## Current limitations

- The API uses one shared bearer token; there is no end-user identity, organization isolation, or per-run authorization model.
- The only included store is process-memory storage. It loses all runs after restart and is not a distributed queue.
- The API and worker must not be exposed publicly in the memory-store configuration.

## Input and generated output

- API request bodies are bounded to 64 KiB.
- Generated files must use safe relative paths and an explicit static-file extension allowlist.
- Hidden files, `.env*`, credentials, key/certificate formats, npm manifests, GitHub workflows, path traversal, duplicate paths, and oversized files are rejected.
- Generated website JavaScript is untrusted and must never execute inside a privileged worker context.
- Future browser QA must be restricted to the exact preview origin associated with the run.

## Credentials

Put credentials only in the relevant deployment platform's secret manager. Never place tokens, service-role keys, certificates, or provider credentials in repository files, generated artifacts, logs, or chat messages. `.env.example` contains placeholders only.

## Required before production

Use a durable store with row-level tenant isolation, atomic queue claims, lease heartbeat, fencing and idempotency constraints. Use short-lived, path-scoped artifact URLs. Keep GitHub permissions least-privileged. Fail closed on missing preview/QA evidence. Keep production deployment separate and require explicit approval.
