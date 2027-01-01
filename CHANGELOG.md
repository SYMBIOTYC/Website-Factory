# Changelog

## 0.1.0 — 2027-01-01

Reconstructed foundation, not a restoration of the previously referenced v0.5.x binary/source tree.

- Added guarded run state machine and four-stage queue contract.
- Added in-memory run store with idempotency, ordered claims, expiring leases, fencing tokens, failure tracking, and exact-stage retries.
- Added authenticated HTTP API and bounded JSON input handling.
- Added generated-file validation for path traversal, hidden files, secrets, unsupported extensions, duplicates, and file-size limits.
- Added injectable worker core and explicit fail-closed standalone worker behavior.
- Added API, store, validation, worker, and HTTP server tests.
