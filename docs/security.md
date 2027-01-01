# Security boundaries

## Current limitations

- The API uses one shared bearer token; there is no end-user identity, organization isolation, or per-run authorization model.
- The memory store is process-local and loses all runs after restart. Use the Supabase adapter only with a dedicated Website Factory project.
- The API and worker must not be exposed publicly in the memory-store configuration.

## Input and generated output

- API request bodies are bounded to 64 KiB.
- Generated files must use safe relative paths and an explicit static-file extension allowlist.
- Hidden files, `.env*`, credentials, key/certificate formats, npm manifests, GitHub workflows, path traversal, duplicate paths, and oversized files are rejected.
- Generated website JavaScript is untrusted and must never execute inside a privileged worker context.
- Future browser QA must be restricted to the exact preview origin associated with the run.

## Credentials

Keep `WEBSITE_FACTORY_SUPABASE_SERVICE_ROLE_KEY` server-side in the API and worker secret managers only; never expose it to a browser. Remote Supabase endpoints must use HTTPS; plaintext HTTP is accepted only for local loopback development. Put all other credentials only in the relevant deployment platform's secret manager. Never place tokens, service-role keys, certificates, or provider credentials in repository files, generated artifacts, logs, or chat messages. `.env.example` contains placeholders only.

## Required before production

Before a shared release, add end-user authentication and row-level tenant isolation. The queue migration already includes atomic claims, lease heartbeat, fencing and idempotency constraints. Its privileged `SECURITY DEFINER` RPCs use an empty `search_path`, schema-qualified table references, and explicit `EXECUTE` grants only to `service_role`; client roles and `PUBLIC` are revoked. Use short-lived, path-scoped artifact URLs. Keep GitHub permissions least-privileged. Fail closed on missing preview/QA evidence. Keep production deployment separate and require explicit approval.
