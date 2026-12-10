-- Local-only test for 20261210000400_gemini_legacy_key_copy.sql and its .down.sql.
-- Run on a scratch database, from the repo root, after local_stub.sql:
--   psql -d scratch -f supabase/migrations-pending/verify/local_stub.sql
--   psql -d scratch -v ON_ERROR_STOP=1 -f supabase/tests-local/gemini_legacy_key_copy.test.sql
-- Everything runs in one transaction and is rolled back. Keys are fake; no check prints a key value.
\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean);

-- The legacy policy calls auth.uid(), which local_stub.sql does not define.
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
\i supabase/migrations/20261207161217_customer_provider_credentials.sql
\i supabase/migrations/20261207162457_provider_key_format.sql
\i supabase/migrations-pending/20261210000000_model_registry.sql

\set u1 '11111111-1111-4111-8111-111111111111'
\set u2 '22222222-2222-4222-8222-222222222222'
\set u3 '33333333-3333-4333-8333-333333333333'
\set gem 'aaaaaaaa-0000-4000-8000-000000000001'
\set dup 'aaaaaaaa-0000-4000-8000-000000000002'
\set oth 'aaaaaaaa-0000-4000-8000-000000000003'

insert into auth.users (id) values (:'u1'), (:'u2'), (:'u3');
insert into public.ai_providers (id, slug, wire_format, base_url, key_secret_name, priority)
  values (:'oth', 'provider-b', 'openai_compatible', 'https://provider-b.fake.test/v1', 'FAKE_PROVIDER_B', 5);

-- Legacy rows. U1 has only a legacy key; U2 and U3 also get registry rows below.
select public.ocade_save_provider_key(:'u1', 'LEGACY-GEMINI-KEY-U1-0001');
select public.ocade_save_provider_key(:'u2', 'LEGACY-GEMINI-KEY-U2-0002');
select public.ocade_save_provider_key(:'u3', 'LEGACY-GEMINI-KEY-U3-0003');

-- Refuses when no Gemini provider exists, and writes nothing. The raise text is checked in the run output.
\set ON_ERROR_STOP 0
savepoint no_provider;
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql
rollback to savepoint no_provider;
\set ON_ERROR_STOP 1
insert into results select 'no Gemini provider: copy writes nothing', (select count(*) from public.ai_provider_keys) = 0;

-- Refuses when two enabled Gemini providers match, and writes nothing.
insert into public.ai_providers (id, slug, wire_format, base_url, key_secret_name, priority)
  values (:'gem', 'gemini-test', 'google_gemini', 'https://generativelanguage.googleapis.com', 'GEMINI_API_KEY', 20),
         (:'dup', 'gemini-dup', 'google_gemini', 'https://generativelanguage.googleapis.com', 'GEMINI_API_KEY', 19);
\set ON_ERROR_STOP 0
savepoint two_providers;
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql
rollback to savepoint two_providers;
\set ON_ERROR_STOP 1
insert into results select 'two Gemini providers: copy writes nothing', (select count(*) from public.ai_provider_keys) = 0;
update public.ai_providers set enabled = false where id = :'dup';

-- Registry state before the copy: U2 has a live key, U3 has a revoked one.
select public.ocade_save_registry_provider_key(:'u2', :'gem', 'REGISTRY-KEY-U2-0009');
select public.ocade_save_registry_provider_key(:'u3', :'gem', 'REGISTRY-KEY-U3-0008');
select public.ocade_revoke_registry_provider_key(:'u3', :'gem');
select count(*) as v_base from vault.secrets \gset

-- First run.
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql
insert into results select 'copy: U1 gets one live Gemini row', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u1' and provider_id = :'gem' and status <> 'revoked') = 1;
insert into results select 'copy: status pending and key_last4 from legacy', (select k.status = 'pending' and k.key_last4 = c.last_four from public.ai_provider_keys k join public.ocade_provider_credentials c on c.user_id = k.user_id where k.owner = 'customer' and k.user_id = :'u1');
insert into results select 'copy: read returns the legacy key', (select api_key from public.ocade_read_registry_provider_key(:'u1', :'gem')) = 'LEGACY-GEMINI-KEY-U1-0001';
insert into results select 'copy: Vault secret is new, not the legacy id', (select vault_secret_id from public.ai_provider_keys where owner = 'customer' and user_id = :'u1') is distinct from (select secret_id from public.ocade_provider_credentials where user_id = :'u1');
insert into results select 'copy: U2 registry key kept, not the legacy one', (select api_key from public.ocade_read_registry_provider_key(:'u2', :'gem')) = 'REGISTRY-KEY-U2-0009';
insert into results select 'copy: U2 has one live row', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u2' and status <> 'revoked') = 1;
insert into results select 'copy: U3 revoked key not resurrected', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u3' and status <> 'revoked') = 0 and (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u3') = 1;
insert into results select 'copy: exactly one Vault secret added', (select count(*) from vault.secrets) = :v_base + 1;
insert into results select 'copy: legacy rows and their Vault secrets kept', (select count(*) from public.ocade_provider_credentials) = 3 and (select count(*) from public.ocade_provider_credentials c join vault.secrets s on s.id = c.secret_id) = 3;

-- Second run changes nothing: same rows, same Vault ids, same Vault count.
create temp table snap as select id, vault_secret_id from public.ai_provider_keys;
select count(*) as v_after_first from vault.secrets \gset
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql
insert into results select 'rerun: no new rows', (select count(*) from public.ai_provider_keys) = (select count(*) from snap);
insert into results select 'rerun: no new Vault secrets', (select count(*) from vault.secrets) = :v_after_first;
insert into results select 'rerun: Vault ids unchanged', not exists (select 1 from snap s join public.ai_provider_keys k on k.id = s.id where s.vault_secret_id is distinct from k.vault_secret_id);
insert into results select 'rerun: U1 key unchanged', (select api_key from public.ocade_read_registry_provider_key(:'u1', :'gem')) = 'LEGACY-GEMINI-KEY-U1-0001';

-- Down: removes only the copy, and its Vault secret goes with it.
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.down.sql
insert into results select 'down: U1 copy removed', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u1') = 0;
insert into results select 'down: U2 registry key kept', (select api_key from public.ocade_read_registry_provider_key(:'u2', :'gem')) = 'REGISTRY-KEY-U2-0009';
insert into results select 'down: U3 revoked row kept', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u3') = 1;
insert into results select 'down: Vault back to pre-copy count', (select count(*) from vault.secrets) = :v_base;
insert into results select 'down: legacy rows and secrets kept', (select count(*) from public.ocade_provider_credentials) = 3 and (select count(*) from public.ocade_provider_credentials c join vault.secrets s on s.id = c.secret_id) = 3;

-- Copy again, then revoke it. A re-run must not bring the revoked copy back.
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql
insert into results select 'recopy: U1 has a live copy again', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u1' and status <> 'revoked') = 1;
insert into results select 'revoke of the copy returns true', public.ocade_revoke_registry_provider_key(:'u1', :'gem');
insert into results select 'revoke keeps the legacy row and its Vault secret', (select count(*) from public.ocade_provider_credentials c join vault.secrets s on s.id = c.secret_id where c.user_id = :'u1') = 1;
\i supabase/migrations-pending/20261210000400_gemini_legacy_key_copy.sql
insert into results select 'revoked copy not resurrected on rerun', (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u1' and status <> 'revoked') = 0 and (select count(*) from public.ai_provider_keys where owner = 'customer' and user_id = :'u1') = 1;
insert into results select 'after revoke: Vault back to pre-copy count', (select count(*) from vault.secrets) = :v_base;

select name, case when ok then 'PASS' else 'FAIL' end as result from results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
do $$ begin
  if exists (select 1 from results where not ok) then
    raise exception 'gemini_legacy_key_copy: one or more checks failed';
  end if;
end $$;
rollback;
