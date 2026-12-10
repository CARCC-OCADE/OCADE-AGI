\set ON_ERROR_STOP 0
begin;
create temp table results (name text, ok boolean);
-- Stand-in for the deployed public.ocade_account_unlimited(target_user): lists the users in a temp table.
create temp table unlimited_accounts (user_id uuid primary key);
create or replace function public.ocade_account_unlimited(target_user uuid)
returns table (why text, ends_at timestamptz) language sql stable as $$
  select 'test'::text, null::timestamptz from pg_temp.unlimited_accounts where user_id = target_user
$$;
insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111');
insert into public.ai_providers (id, slug, wire_format, base_url, key_secret_name, priority)
  values ('aaaaaaaa-0000-4000-8000-000000000001', 'provider-a', 'openai_compatible', 'https://provider-a.fake.test/v1', 'FAKE_PROVIDER_A', 10);
insert into public.ai_models (id, provider_id, model_id, status, usage_limit_hundredths, usage_window_seconds)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'model-a', 'active', 200, 86400);
insert into public.ai_models (id, provider_id, model_id, status, usage_unlimited, usage_window_seconds)
  values ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'model-open', 'active', true, 86400);

-- Model rows must name a cap or say they are unlimited. Nothing is implicit.
do $$ begin
  insert into public.ai_models (provider_id, model_id, status, usage_window_seconds)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'model-nolimit', 'active', 86400);
  insert into results values ('no limit and not unlimited is refused', false);
exception when check_violation then insert into results values ('no limit and not unlimited is refused', true); end $$;
do $$ begin
  insert into public.ai_models (provider_id, model_id, status, usage_limit_hundredths, usage_unlimited, usage_window_seconds)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'model-both', 'active', 100, true, 86400);
  insert into results values ('limit and unlimited together are refused', false);
exception when check_violation then insert into results values ('limit and unlimited together are refused', true); end $$;
do $$ begin
  insert into public.ai_models (provider_id, model_id, status, usage_limit_hundredths, usage_window_seconds)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'model-short-window', 'active', 100, 60);
  insert into results values ('window under one hour is refused', false);
exception when check_violation then insert into results values ('window under one hour is refused', true); end $$;

-- Grant: one use is 100 hundredths. A first charge over the cap is refused outright.
do $$ begin
  perform * from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', 300);
  insert into results values ('first charge above cap is refused', (select is_granted is false from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', 300)));
end $$;

select is_granted as granted, granted_window_start is not null as has_window from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', 100) \gset
insert into results values ('first use granted', :'granted' = 't');
insert into results values ('usage recorded at one use', (select used_hundredths from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000001') = 100);

select is_granted as granted from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', 100) \gset
insert into results values ('second use reaches the cap and is granted', :'granted' = 't');
select is_granted as granted from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', 100) \gset
insert into results values ('use past the cap is denied', :'granted' = 'f');
insert into results values ('denied use does not charge', (select used_hundredths from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000001') = 200);

-- Account flagged unlimited (read inside the grant): served past the cap, still recorded.
insert into pg_temp.unlimited_accounts values ('11111111-1111-4111-8111-111111111111');
select is_granted as granted from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', 100) \gset
delete from pg_temp.unlimited_accounts;
insert into results values ('unenforced grant is granted past the cap', :'granted' = 't');
insert into results values ('unenforced grant is still recorded', (select used_hundredths from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000001') = 300);

-- Refund gives the charge back and never goes below zero.
select public.ocade_registry_refund_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', date_bin(make_interval(secs => 86400), statement_timestamp(), timestamptz '2000-01-01 00:00:00+00'), 100);
insert into results values ('refund decrements the charge', (select used_hundredths from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000001') = 200);
select public.ocade_registry_refund_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000001', date_bin(make_interval(secs => 86400), statement_timestamp(), timestamptz '2000-01-01 00:00:00+00'), 99999);
insert into results values ('refund never goes below zero', (select used_hundredths from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000001') = 0);

-- Unlimited model: the ledger records use but never refuses it.
select is_granted as granted from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-0000-4000-8000-000000000002', 100) \gset
insert into results values ('unlimited model is granted', :'granted' = 't');
insert into results values ('unlimited model still records use', (select used_hundredths from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000002') = 100);

-- Unknown model is refused with a foreign key error, not a grant.
do $$ begin
  perform * from public.ocade_registry_grant_permit('11111111-1111-4111-8111-111111111111', '99999999-0000-4000-8000-000000000009', 100);
  insert into results values ('unknown model is refused', false);
exception when foreign_key_violation then insert into results values ('unknown model is refused', true); end $$;

-- Window alignment: a request in the window shares the window_start of its neighbours.
insert into results values ('window start aligns to the configured length',
  (select window_start = date_bin(make_interval(secs => 86400), window_start, timestamptz '2000-01-01 00:00:00+00') from public.ai_usage_windows where model_id='bbbbbbbb-0000-4000-8000-000000000001' limit 1));

-- Grants: only service_role may call these.
insert into results select 'service_role can grant', has_function_privilege('service_role', 'public.ocade_registry_grant_permit(uuid,uuid,bigint)', 'EXECUTE');
insert into results select 'authenticated cannot grant', not has_function_privilege('authenticated', 'public.ocade_registry_grant_permit(uuid,uuid,bigint)', 'EXECUTE');
insert into results select 'anon cannot refund', not has_function_privilege('anon', 'public.ocade_registry_refund_permit(uuid,uuid,timestamptz,bigint)', 'EXECUTE');
insert into results select 'authenticated cannot read the ledger', not has_table_privilege('authenticated', 'public.ai_usage_windows', 'SELECT');

select name, case when ok then 'PASS' else 'FAIL' end as result from results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
rollback;
