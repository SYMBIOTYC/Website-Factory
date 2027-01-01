import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../supabase/migrations/202701010001_website_factory_durable_queue.sql', import.meta.url);

test('durable queue migration defines atomic claim, fencing, idempotency, and service-role-only RPCs', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  for (const name of [
    'wf_runs', 'wf_jobs', 'wf_idempotency', 'wf_create_run', 'wf_get_run',
    'wf_claim_next_job', 'wf_renew_job_lease', 'wf_complete_job', 'wf_fail_job', 'wf_retry_run'
  ]) assert.match(sql, new RegExp(name));
  assert.match(sql, /for update of j skip locked/i);
  assert.match(sql, /on conflict \(idempotency_key\) do nothing/i);
  assert.match(sql, /fence = p_fence/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on function public\.wf_claim_next_job\(text, integer\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.wf_claim_next_job\(text, integer\) to service_role/i);
  assert.equal((sql.match(/set search_path = ''/g) ?? []).length, 7);
  assert.doesNotMatch(sql, /set search_path = public, pg_temp/i);
});
