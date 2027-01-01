# Contributing

1. Keep public contracts documented in `docs/` and tested.
2. Follow test-driven development: write a failing regression test first.
3. Run `npm run check` before submitting changes.
4. Keep SQL changes in timestamped `supabase/migrations/` files and verify them against a disposable dedicated Postgres/Supabase project before production.
5. Never apply Website Factory migrations to SpineAnimator, customer, or other unrelated projects.
4. Keep generated website output separate from the trusted runner and never execute generated build scripts in privileged workers.
5. Do not add real credentials, `.env` files, deployment keys, certificates, or private user data.
6. Do not add an automatic production deploy stage. Release remains a separate, manually approved operation.
7. Treat provider timeouts as unknown outcomes. Make external stage effects idempotent and preserve enough state to reconcile before retrying.
