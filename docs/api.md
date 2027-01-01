# HTTP API contract

All `/api/*` routes require `Authorization: Bearer <WEBSITE_FACTORY_API_TOKEN>`. `/health` is public. Responses are JSON and include `Cache-Control: no-store`.

## Create a run

`POST /api/runs`

```json
{
  "name": "Company homepage",
  "brief": "Build a concise, accessible company website",
  "target": "preview",
  "metadata": {}
}
```

`target` is optional and defaults to `preview`. Any other target is rejected. Maximum brief length is 12,000 characters. Request bodies are limited to 64 KiB.

Optional `Idempotency-Key` is retained by the active store. Repeating the same key and payload returns the same run. Reusing it with a different payload returns `409 CONFLICT`. The Supabase adapter enforces this atomically through a unique key and transaction in `wf_create_run`; the memory adapter is only process-local.

Successful creation returns `202 Accepted`:

```json
{
  "id": "<run UUID>",
  "state": "REQUESTED",
  "statusUrl": "/api/runs/<run UUID>"
}
```

## Get run

`GET /api/runs/{runId}` returns the run, stage jobs, attempts, and results, or `404 NOT_FOUND`.

## Retry failed stage

`POST /api/runs/{runId}/retry` requeues only the failed stage. Previous successful stages remain successful. The current memory store returns `404` for an unknown run and a validation/conflict error for a run that is not failed.

## Error envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "brief is required"
  }
}
```

Status codes: `400` malformed request, `401` missing/invalid bearer token, `404` unknown route/run, `409` idempotency conflict, `413` request too large, `422` invalid input, `500` internal error. Internal exception details are not exposed for `500` responses.
