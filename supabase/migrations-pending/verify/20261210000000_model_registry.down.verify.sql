\set ON_ERROR_STOP 1
-- Down migration leaves no customer key secret in Vault. Runs the down file inside a transaction
-- and rolls back, so the schema under test is restored at the end.
begin;
create temp table results (name text, ok boolean);
insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111');
insert into public.ai_providers (id, slug, wire_format, base_url, key_secret_name, priority)
  values ('aaaaaaaa-0000-4000-8000-000000000001', 'provider-a', 'openai_compatible', 'https://provider-a.fake.test/v1', 'FAKE_PROVIDER_A', 10);
select public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'FAKE-BYOK-KEY-DOWN-0000001');
select count(*) as pre_down from vault.secrets \gset

\i supabase/migrations-pending/20261210000000_model_registry.down.sql

insert into results select 'down leaves no customer key secret in Vault', (select count(*) from vault.secrets) = 0;
insert into results select 'down ran before the check (secret existed first)', :pre_down = 1;

select name, case when ok then 'PASS' else 'FAIL' end as result from results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
rollback;
