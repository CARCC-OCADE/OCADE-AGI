\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean);
insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111'), ('33333333-3333-4333-8333-333333333333');
insert into public.ai_providers (id, slug, wire_format, base_url, key_secret_name, priority)
  values ('aaaaaaaa-0000-4000-8000-000000000001', 'provider-a', 'openai_compatible', 'https://provider-a.fake.test/v1', 'FAKE_PROVIDER_A', 10),
         ('aaaaaaaa-0000-4000-8000-000000000002', 'provider-b', 'openai_compatible', 'https://provider-b.fake.test/v1', 'FAKE_PROVIDER_B', 5);

-- Save, read back.
select public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'FAKE-BYOK-KEY-SQL-0000001');
insert into results select 'read returns saved key', (select api_key from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) = 'FAKE-BYOK-KEY-SQL-0000001';
insert into results select 'read is scoped to provider (B has none)', (select api_key from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000002')) is null;
insert into results select 'read is scoped to user', (select api_key from public.ocade_read_registry_provider_key('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-0000-4000-8000-000000000001')) is null;
insert into results select 'key_last4 stored, not the key', (select key_last4 from public.ai_provider_keys where user_id='11111111-1111-4111-8111-111111111111') = '0001';

-- Re-save re-points the row and deletes the old Vault secret (no orphan).
select count(*) as before from vault.secrets \gset
select public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'FAKE-BYOK-KEY-SQL-0000002');
insert into results select 'resave returns new key', (select api_key from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) = 'FAKE-BYOK-KEY-SQL-0000002';
insert into results select 'resave leaves exactly one live row', (select count(*) from public.ai_provider_keys where user_id='11111111-1111-4111-8111-111111111111') = 1;
insert into results select 'resave leaves no orphan Vault secret', (select count(*) from vault.secrets) = :before;

-- Invalid format refused before Vault is touched.
select count(*) as pre_invalid from vault.secrets \gset
do $$ begin
  perform public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'short');
  insert into results values ('invalid format refused', false);
exception when check_violation then insert into results values ('invalid format refused', true); end $$;
insert into results select 'invalid format wrote no Vault secret', (select count(*) from vault.secrets) = :pre_invalid;

-- Revoke: read returns null and the Vault secret is deleted.
select count(*) as pre_rev from vault.secrets \gset
insert into results select 'revoke returns true once', public.ocade_revoke_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001');
insert into results select 'revoked key is not read', (select api_key from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) is null;
insert into results select 'revoke deletes exactly its Vault secret', (select count(*) from vault.secrets) = :pre_rev - 1;
insert into results select 'second revoke returns false', public.ocade_revoke_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001') = false;

-- A revoked slot allows a fresh key (partial unique index excludes revoked).
select public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'FAKE-BYOK-KEY-SQL-0000003');
insert into results select 'save after revoke works', (select api_key from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) = 'FAKE-BYOK-KEY-SQL-0000003';

-- Invalid status is not readable.
update public.ai_provider_keys set status = 'invalid' where user_id='11111111-1111-4111-8111-111111111111' and status <> 'revoked';
insert into results select 'invalid key is not read', (select api_key from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) is null;
insert into results select 'invalid key reports status invalid, not absent', (select key_status from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) = 'invalid';

-- Mark invalid: only a live row changes; the key value is kept out of the status change.
select public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'FAKE-BYOK-KEY-SQL-0000004');
select count(*) as pre_mark from vault.secrets \gset
insert into results select 'mark invalid returns true for a live key', public.ocade_mark_registry_provider_key_invalid('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001');
insert into results select 'mark invalid keeps the Vault secret (re-save replaces it)', (select count(*) from vault.secrets) = :pre_mark;
insert into results select 'mark invalid again returns false', public.ocade_mark_registry_provider_key_invalid('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001') = false;
insert into results select 'marked-invalid key is not usable', (select key_status from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) = 'invalid';
select public.ocade_save_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001', 'FAKE-BYOK-KEY-SQL-0000005');
insert into results select 're-save after invalid makes the key live again', (select key_status from public.ocade_read_registry_provider_key('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')) = 'pending';

-- Delete of a row removes its Vault secret.
select count(*) as pre_del from vault.secrets \gset
delete from public.ai_provider_keys where user_id='11111111-1111-4111-8111-111111111111' and status <> 'revoked';
insert into results select 'row delete removes Vault secret', (select count(*) from vault.secrets) = :pre_del - 1;

-- Grants: only service_role may execute.
insert into results select 'service_role can execute read', has_function_privilege('service_role', 'public.ocade_read_registry_provider_key(uuid,uuid)', 'EXECUTE');
insert into results select 'service_role can execute mark invalid', has_function_privilege('service_role', 'public.ocade_mark_registry_provider_key_invalid(uuid,uuid)', 'EXECUTE');
insert into results select 'anon cannot execute mark invalid', not has_function_privilege('anon', 'public.ocade_mark_registry_provider_key_invalid(uuid,uuid)', 'EXECUTE');
insert into results select 'authenticated cannot execute mark invalid', not has_function_privilege('authenticated', 'public.ocade_mark_registry_provider_key_invalid(uuid,uuid)', 'EXECUTE');
insert into results select 'PUBLIC has no EXECUTE on any registry function', not exists (
  select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where a.grantee = 0 and a.privilege_type = 'EXECUTE'
     and p.oid in ('public.ocade_read_registry_provider_key(uuid,uuid)'::regprocedure,
                   'public.ocade_save_registry_provider_key(uuid,uuid,text)'::regprocedure,
                   'public.ocade_revoke_registry_provider_key(uuid,uuid)'::regprocedure,
                   'public.ocade_cleanup_registry_key_secret()'::regprocedure));
insert into results select 'anon cannot execute read', not has_function_privilege('anon', 'public.ocade_read_registry_provider_key(uuid,uuid)', 'EXECUTE');
insert into results select 'authenticated cannot execute read', not has_function_privilege('authenticated', 'public.ocade_read_registry_provider_key(uuid,uuid)', 'EXECUTE');
insert into results select 'authenticated cannot execute save', not has_function_privilege('authenticated', 'public.ocade_save_registry_provider_key(uuid,uuid,text)', 'EXECUTE');
insert into results select 'anon cannot execute revoke', not has_function_privilege('anon', 'public.ocade_revoke_registry_provider_key(uuid,uuid)', 'EXECUTE');
insert into results select 'authenticated cannot read key tables', not has_table_privilege('authenticated', 'public.ai_provider_keys', 'SELECT') and not has_table_privilege('anon', 'public.ai_provider_keys', 'SELECT');

select name, case when ok then 'PASS' else 'FAIL' end as result from results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
rollback;
