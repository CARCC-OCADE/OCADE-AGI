-- Local-only test for 20261210000000_model_registry.sql: the BYOK route read and the
-- single-call allowance grant the companion relies on.
-- Run on a scratch PostgreSQL 16 database, from the repo root:
--   psql -d scratch -f supabase/migrations-pending/verify/local_stub.sql
--   psql -d scratch -f supabase/migrations-pending/20261210000000_model_registry.sql
--   psql -d scratch -v ON_ERROR_STOP=1 -f supabase/tests-local/model_registry_routing.test.sql
-- Everything runs in one transaction and is rolled back. Every key is an obviously fake string.
\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean);
grant all on results to service_role;

\set u1 '11111111-1111-4111-8111-111111111111'
\set u2 '22222222-2222-4222-8222-222222222222'
\set pa 'aaaaaaaa-0000-4000-8000-000000000001'
\set pb 'aaaaaaaa-0000-4000-8000-000000000002'
\set ma 'bbbbbbbb-0000-4000-8000-000000000001'

insert into auth.users (id) values (:'u1'), (:'u2');
insert into public.ai_providers (id, slug, wire_format, base_url, key_secret_name, priority) values
  (:'pa', 'provider-a', 'openai_compatible', 'https://provider-a.fake.test/v1', 'FAKE_PROVIDER_A', 10),
  (:'pb', 'provider-b', 'openai_compatible', 'https://provider-b.fake.test/v1', 'FAKE_PROVIDER_B', 5);
insert into public.ai_models (id, provider_id, model_id, status, usage_limit_hundredths, usage_window_seconds)
  values (:'ma', :'pa', 'model-a', 'active', 100, 86400);

-- ---------------------------------------------------------------------------
-- BYOK route: a saved key for the provider is returned (route to BYOK); no key means no row
-- (route to the managed slot); a refused key returns its status and never the secret.
-- ---------------------------------------------------------------------------
select public.ocade_save_registry_provider_key(:'u1', :'pa', 'FAKE-BYOK-KEY-ROUTING-0001');

insert into results select 'saved key for provider A routes to BYOK with that key',
  (select count(*) = 1 and bool_and(key_status = 'pending' and api_key = 'FAKE-BYOK-KEY-ROUTING-0001')
     from public.ocade_read_registry_provider_key(:'u1', :'pa'));
insert into results select 'no key for provider B routes to managed (no row)',
  (select count(*) = 0 from public.ocade_read_registry_provider_key(:'u1', :'pb'));
insert into results select 'another user has no key for provider A (no row)',
  (select count(*) = 0 from public.ocade_read_registry_provider_key(:'u2', :'pa'));

select public.ocade_mark_registry_provider_key_invalid(:'u1', :'pa');
insert into results select 'a rejected key reads as invalid with no secret',
  (select count(*) = 1 and bool_and(key_status = 'invalid' and api_key is null)
     from public.ocade_read_registry_provider_key(:'u1', :'pa'));

select public.ocade_revoke_registry_provider_key(:'u1', :'pa');
insert into results select 'a revoked key routes to managed again (no row)',
  (select count(*) = 0 from public.ocade_read_registry_provider_key(:'u1', :'pa'));

insert into results select 'the key view never exposes a vault id',
  not exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'ai_customer_provider_keys'
                 and column_name = 'vault_secret_id');

-- ---------------------------------------------------------------------------
-- Allowance: one RPC call per charge. The account's unlimited flag is read inside the grant,
-- so the companion makes no second call, and there is no caller-supplied enforcement flag.
-- ---------------------------------------------------------------------------
insert into results select 'grant takes (user, model, cost) only',
  to_regprocedure('public.ocade_registry_grant_permit(uuid,uuid,bigint)') is not null;
insert into results select 'the caller-supplied enforce flag is gone',
  to_regprocedure('public.ocade_registry_grant_permit(uuid,uuid,boolean,bigint)') is null;

-- Without public.ocade_account_unlimited the grant fails closed: it raises and charges nothing.
create function pg_temp.grant_raises(u uuid, m uuid) returns text language plpgsql as $$
begin
  perform * from public.ocade_registry_grant_permit(u, m, 100);
  return 'granted';
exception when others then
  return sqlstate;
end $$;
drop function if exists public.ocade_account_unlimited(uuid);
insert into results select 'missing unlimited lookup raises undefined_function', pg_temp.grant_raises(:'u1', :'ma') = '42883';
insert into results select 'missing unlimited lookup charges nothing',
  not exists (select 1 from public.ai_usage_windows where model_id = :'ma');

-- Stand-in for the deployed ocade_account_unlimited(target_user): rows for flagged users.
create temp table unlimited_accounts (user_id uuid primary key, broken boolean not null default false);
grant select on unlimited_accounts to service_role;
create function public.ocade_account_unlimited(target_user uuid)
returns table (why text, ends_at timestamptz) language plpgsql stable as $$
begin
  if exists (select 1 from pg_temp.unlimited_accounts a where a.user_id = target_user and a.broken) then
    raise exception 'unlimited lookup failed';
  end if;
  return query select 'test'::text, null::timestamptz from pg_temp.unlimited_accounts a where a.user_id = target_user;
end $$;
grant execute on function public.ocade_account_unlimited(uuid) to service_role;

-- The companion's call, as the companion's role.
set local role service_role;

select is_granted as granted from public.ocade_registry_grant_permit(:'u1', :'ma', 100) \gset
insert into results values ('service_role: first use within the cap is granted', :'granted' = 't');
select is_granted as granted from public.ocade_registry_grant_permit(:'u1', :'ma', 100) \gset
insert into results values ('service_role: use past the cap is denied in the same call', :'granted' = 'f');
insert into results select 'a denied call does not charge',
  (select used_hundredths from public.ai_usage_windows where user_id = :'u1' and model_id = :'ma') = 100;
reset role;

insert into unlimited_accounts values (:'u1', false);
set local role service_role;
select is_granted as granted from public.ocade_registry_grant_permit(:'u1', :'ma', 100) \gset
insert into results values ('flagged account is granted past the cap in one call', :'granted' = 't');
insert into results select 'flagged account use is still charged',
  (select used_hundredths from public.ai_usage_windows where user_id = :'u1' and model_id = :'ma') = 200;
select is_granted as granted from public.ocade_registry_grant_permit(:'u2', :'ma', 100) \gset
insert into results values ('the flag is per account: another user keeps the cap', :'granted' = 't');
select is_granted as granted from public.ocade_registry_grant_permit(:'u2', :'ma', 100) \gset
insert into results values ('the unflagged user is denied past the cap', :'granted' = 'f');
reset role;

update unlimited_accounts set broken = true where user_id = :'u1';
insert into results select 'a failing unlimited lookup raises (companion answers 503)', pg_temp.grant_raises(:'u1', :'ma') = 'P0001';
insert into results select 'a failing unlimited lookup charges nothing',
  (select used_hundredths from public.ai_usage_windows where user_id = :'u1' and model_id = :'ma') = 200;

insert into results select 'authenticated cannot call the grant',
  not has_function_privilege('authenticated', 'public.ocade_registry_grant_permit(uuid,uuid,bigint)', 'EXECUTE');
insert into results select 'anon cannot call the grant',
  not has_function_privilege('anon', 'public.ocade_registry_grant_permit(uuid,uuid,bigint)', 'EXECUTE');

select name, case when ok then 'PASS' else 'FAIL' end as result from results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
rollback;
