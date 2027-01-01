-- SYMBIOTYC Website Factory durable queue.
-- Apply only to a dedicated Website Factory Supabase project. Do not apply to
-- unrelated SpineAnimator or customer projects.

create table if not exists public.wf_runs (
  id uuid primary key default gen_random_uuid(),
  request jsonb not null,
  state text not null default 'REQUESTED' check (state in (
    'REQUESTED', 'SPECIFIED', 'IMPLEMENTING', 'BUILT', 'VISUAL_QA',
    'E2E_QA', 'READY_FOR_RELEASE', 'DEPLOYED', 'FAILED'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deployed_at timestamptz,
  failed_stage text check (failed_stage is null or failed_stage in ('SPECIFY', 'IMPLEMENT', 'VISUAL_QA', 'E2E_QA')),
  error text,
  results jsonb not null default '{}'::jsonb check (jsonb_typeof(results) = 'object')
);

create table if not exists public.wf_jobs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.wf_runs(id) on delete cascade,
  stage text not null check (stage in ('SPECIFY', 'IMPLEMENT', 'VISUAL_QA', 'E2E_QA')),
  status text not null default 'QUEUED' check (status in ('QUEUED', 'LEASED', 'SUCCEEDED', 'FAILED')),
  attempts integer not null default 0 check (attempts >= 0),
  fence bigint not null default 0 check (fence >= 0),
  lease_owner text,
  lease_expires_at timestamptz,
  state_before_stage text,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  unique (run_id, stage),
  check ((status = 'LEASED' and lease_owner is not null and lease_expires_at is not null) or status <> 'LEASED')
);

create table if not exists public.wf_idempotency (
  idempotency_key text primary key,
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  run_id uuid not null references public.wf_runs(id) deferrable initially deferred,
  created_at timestamptz not null default now()
);

create index if not exists wf_runs_queue_order_idx on public.wf_runs (created_at, id)
  where state not in ('FAILED', 'READY_FOR_RELEASE', 'DEPLOYED');
create index if not exists wf_jobs_claim_idx on public.wf_jobs (status, lease_expires_at, created_at);
create index if not exists wf_jobs_run_stage_idx on public.wf_jobs (run_id, stage);

alter table public.wf_runs enable row level security;
alter table public.wf_jobs enable row level security;
alter table public.wf_idempotency enable row level security;

revoke all on table public.wf_runs, public.wf_jobs, public.wf_idempotency from public, anon, authenticated;
grant all on table public.wf_runs, public.wf_jobs, public.wf_idempotency to service_role;

create or replace function public.wf_get_run(p_run_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', r.id::text,
    'request', r.request,
    'state', r.state,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'deployedAt', r.deployed_at,
    'failedStage', r.failed_stage,
    'error', r.error,
    'results', r.results,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id::text,
        'runId', j.run_id::text,
        'stage', j.stage,
        'status', j.status,
        'attempts', j.attempts,
        'fence', j.fence,
        'leaseOwner', j.lease_owner,
        'leaseExpiresAt', case when j.lease_expires_at is null then null else floor(extract(epoch from j.lease_expires_at) * 1000)::bigint end,
        'stateBeforeStage', j.state_before_stage,
        'result', j.result,
        'error', j.error,
        'createdAt', j.created_at
      ) order by case j.stage when 'SPECIFY' then 1 when 'IMPLEMENT' then 2 when 'VISUAL_QA' then 3 else 4 end)
      from public.wf_jobs j where j.run_id = r.id
    ), '[]'::jsonb)
  )
  from public.wf_runs r
  where r.id = p_run_id;
$$;

create or replace function public.wf_create_run(
  p_request jsonb,
  p_idempotency_key text,
  p_request_hash text
)
returns table (run_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run_id uuid;
  v_existing_hash text;
  v_now timestamptz := clock_timestamp();
begin
  if p_request is null or jsonb_typeof(p_request) <> 'object' then
    raise exception 'INVALID_RUN_REQUEST' using errcode = '22023';
  end if;
  if p_request_hash is null or p_request_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'INVALID_REQUEST_HASH' using errcode = '22023';
  end if;
  if p_idempotency_key is not null then
    if length(p_idempotency_key) < 1 or length(p_idempotency_key) > 200 or p_idempotency_key ~ E'[\r\n]' then
      raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = '22023';
    end if;
    v_run_id := gen_random_uuid();
    insert into public.wf_idempotency (idempotency_key, request_hash, run_id)
    values (p_idempotency_key, p_request_hash, v_run_id)
    on conflict (idempotency_key) do nothing
    returning run_id into v_run_id;
    if v_run_id is null then
      select i.request_hash, i.run_id into v_existing_hash, v_run_id
      from public.wf_idempotency i
      where i.idempotency_key = p_idempotency_key
      for update;
      if v_existing_hash is distinct from p_request_hash then
        raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = 'P0001';
      end if;
      return query select v_run_id;
      return;
    end if;
  else
    v_run_id := gen_random_uuid();
  end if;

  insert into public.wf_runs (id, request, state, created_at, updated_at)
  values (v_run_id, p_request, 'REQUESTED', v_now, v_now);

  insert into public.wf_jobs (run_id, stage, status, created_at)
  select v_run_id, s.stage, 'QUEUED', v_now
  from unnest(array['SPECIFY', 'IMPLEMENT', 'VISUAL_QA', 'E2E_QA']::text[]) with ordinality as s(stage, ordinal)
  order by s.ordinal;

  return query select v_run_id;
end;
$$;

create or replace function public.wf_claim_next_job(p_worker_id text, p_lease_ms integer default 60000)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.wf_jobs%rowtype;
  v_run public.wf_runs%rowtype;
  v_now timestamptz := clock_timestamp();
  v_active_state text;
  v_expiry timestamptz;
begin
  if p_worker_id is null or length(btrim(p_worker_id)) = 0 then
    raise exception 'WORKER_ID_REQUIRED' using errcode = '22023';
  end if;
  if p_lease_ms is null or p_lease_ms < 1000 or p_lease_ms > 900000 then
    raise exception 'INVALID_LEASE_DURATION' using errcode = '22023';
  end if;

  select j.* into v_job
  from public.wf_jobs j
  join public.wf_runs r on r.id = j.run_id
  where r.state not in ('FAILED', 'READY_FOR_RELEASE', 'DEPLOYED')
    and (j.status = 'QUEUED' or (j.status = 'LEASED' and j.lease_expires_at <= v_now))
    and not exists (
      select 1 from public.wf_jobs previous
      where previous.run_id = j.run_id
        and case previous.stage when 'SPECIFY' then 1 when 'IMPLEMENT' then 2 when 'VISUAL_QA' then 3 else 4 end
          < case j.stage when 'SPECIFY' then 1 when 'IMPLEMENT' then 2 when 'VISUAL_QA' then 3 else 4 end
        and previous.status <> 'SUCCEEDED'
    )
  order by r.created_at, j.created_at,
    case j.stage when 'SPECIFY' then 1 when 'IMPLEMENT' then 2 when 'VISUAL_QA' then 3 else 4 end
  limit 1
  for update of j skip locked;

  if not found then return null; end if;

  select * into v_run from public.wf_runs r where r.id = v_job.run_id for update;
  v_active_state := case v_job.stage
    when 'SPECIFY' then 'REQUESTED'
    when 'IMPLEMENT' then 'IMPLEMENTING'
    when 'VISUAL_QA' then 'VISUAL_QA'
    else 'E2E_QA'
  end;
  v_expiry := v_now + (p_lease_ms * interval '1 millisecond');

  update public.wf_jobs
  set status = 'LEASED', attempts = attempts + 1, fence = fence + 1,
      lease_owner = p_worker_id, lease_expires_at = v_expiry,
      state_before_stage = v_run.state
  where id = v_job.id
  returning * into v_job;

  update public.wf_runs
  set state = v_active_state, updated_at = v_now
  where id = v_run.id;

  return jsonb_build_object(
    'id', v_job.id::text,
    'runId', v_job.run_id::text,
    'stage', v_job.stage,
    'attempts', v_job.attempts,
    'fence', v_job.fence,
    'leaseOwner', v_job.lease_owner,
    'leaseExpiresAt', floor(extract(epoch from v_job.lease_expires_at) * 1000)::bigint,
    'payload', jsonb_build_object(
      'request', v_run.request,
      'run', jsonb_build_object('id', v_run.id::text, 'state', v_active_state, 'request', v_run.request, 'results', v_run.results),
      'previousResults', v_run.results
    )
  );
end;
$$;

create or replace function public.wf_renew_job_lease(
  p_job_id uuid, p_worker_id text, p_fence bigint, p_lease_ms integer default 60000
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_expiry timestamptz;
begin
  if p_lease_ms is null or p_lease_ms < 1000 or p_lease_ms > 900000 then
    raise exception 'INVALID_LEASE_DURATION' using errcode = '22023';
  end if;
  v_expiry := clock_timestamp() + (p_lease_ms * interval '1 millisecond');
  update public.wf_jobs
  set lease_expires_at = v_expiry
  where id = p_job_id and status = 'LEASED' and lease_owner = p_worker_id
    and fence = p_fence and lease_expires_at > clock_timestamp();
  if not found then raise exception 'LEASE_NOT_RENEWABLE' using errcode = 'P0001'; end if;
  return jsonb_build_object('leaseExpiresAt', floor(extract(epoch from v_expiry) * 1000)::bigint);
end;
$$;

create or replace function public.wf_complete_job(p_job_id uuid, p_worker_id text, p_fence bigint, p_result jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.wf_jobs%rowtype;
  v_done_state text;
  v_now timestamptz := clock_timestamp();
begin
  select * into v_job from public.wf_jobs j where j.id = p_job_id for update;
  if not found or v_job.status <> 'LEASED' or v_job.lease_owner <> p_worker_id
    or v_job.fence <> p_fence or v_job.lease_expires_at <= v_now then
    raise exception 'LEASE_OR_FENCE_INVALID' using errcode = 'P0001';
  end if;
  v_done_state := case v_job.stage
    when 'SPECIFY' then 'SPECIFIED'
    when 'IMPLEMENT' then 'BUILT'
    when 'VISUAL_QA' then 'VISUAL_QA'
    else 'READY_FOR_RELEASE'
  end;
  update public.wf_jobs
  set status = 'SUCCEEDED', result = coalesce(p_result, '{}'::jsonb),
      lease_owner = null, lease_expires_at = null, error = null
  where id = v_job.id;
  update public.wf_runs
  set state = v_done_state,
      results = results || jsonb_build_object(v_job.stage, coalesce(p_result, '{}'::jsonb)),
      updated_at = v_now
  where id = v_job.run_id;
  return public.wf_get_run(v_job.run_id);
end;
$$;

create or replace function public.wf_fail_job(p_job_id uuid, p_worker_id text, p_fence bigint, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.wf_jobs%rowtype;
  v_message text := left(coalesce(p_error, 'Unknown worker error'), 2000);
  v_now timestamptz := clock_timestamp();
begin
  select * into v_job from public.wf_jobs j where j.id = p_job_id for update;
  if not found or v_job.status <> 'LEASED' or v_job.lease_owner <> p_worker_id
    or v_job.fence <> p_fence or v_job.lease_expires_at <= v_now then
    raise exception 'LEASE_OR_FENCE_INVALID' using errcode = 'P0001';
  end if;
  update public.wf_jobs
  set status = 'FAILED', error = v_message, lease_owner = null, lease_expires_at = null
  where id = v_job.id;
  update public.wf_runs
  set state = 'FAILED', failed_stage = v_job.stage, error = v_message, updated_at = v_now
  where id = v_job.run_id;
  return public.wf_get_run(v_job.run_id);
end;
$$;

create or replace function public.wf_retry_run(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run public.wf_runs%rowtype;
  v_job public.wf_jobs%rowtype;
begin
  select * into v_run from public.wf_runs r where r.id = p_run_id for update;
  if not found then return null; end if;
  if v_run.state <> 'FAILED' or v_run.failed_stage is null then
    raise exception 'RUN_NOT_RETRYABLE' using errcode = 'P0001';
  end if;
  select * into v_job from public.wf_jobs j
  where j.run_id = p_run_id and j.stage = v_run.failed_stage for update;
  if not found or v_job.status <> 'FAILED' then
    raise exception 'RUN_NOT_RETRYABLE' using errcode = 'P0001';
  end if;
  update public.wf_jobs
  set status = 'QUEUED', error = null, lease_owner = null, lease_expires_at = null
  where id = v_job.id;
  update public.wf_runs
  set state = coalesce(v_job.state_before_stage, 'REQUESTED'),
      failed_stage = null, error = null, updated_at = clock_timestamp()
  where id = p_run_id;
  return public.wf_get_run(p_run_id);
end;
$$;

revoke all on function public.wf_get_run(uuid) from public, anon, authenticated;
revoke all on function public.wf_create_run(jsonb, text, text) from public, anon, authenticated;
revoke all on function public.wf_claim_next_job(text, integer) from public, anon, authenticated;
revoke all on function public.wf_renew_job_lease(uuid, text, bigint, integer) from public, anon, authenticated;
revoke all on function public.wf_complete_job(uuid, text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.wf_fail_job(uuid, text, bigint, text) from public, anon, authenticated;
revoke all on function public.wf_retry_run(uuid) from public, anon, authenticated;

grant execute on function public.wf_get_run(uuid) to service_role;
grant execute on function public.wf_create_run(jsonb, text, text) to service_role;
grant execute on function public.wf_claim_next_job(text, integer) to service_role;
grant execute on function public.wf_renew_job_lease(uuid, text, bigint, integer) to service_role;
grant execute on function public.wf_complete_job(uuid, text, bigint, jsonb) to service_role;
grant execute on function public.wf_fail_job(uuid, text, bigint, text) to service_role;
grant execute on function public.wf_retry_run(uuid) to service_role;
