-- Run as the migration owner with psql --set fixture_user_id=<tagged-test-user>.
-- Only a tagged synthetic account is allowed; all key changes roll back.
begin;
select set_config('ocade_test.owner_id', :'fixture_user_id', true);
do $$
declare owner_id uuid := current_setting('ocade_test.owner_id')::uuid; other_id uuid := gen_random_uuid();
  old_secret uuid; new_secret uuid;
begin
  assert exists(select 1 from auth.users where id=owner_id and raw_user_meta_data->>'production_verification'='true'), 'Use an explicitly tagged synthetic test account only';
  perform set_config('ocade_test.other_id', other_id::text, true);
  perform public.ocade_save_provider_key(owner_id, 'test_only_not_a_real_provider_key_1234');
  select secret_id into old_secret from public.ocade_provider_credentials where user_id=owner_id;
  assert public.ocade_read_provider_key(owner_id)='test_only_not_a_real_provider_key_1234', 'Encrypted key must round-trip';
  assert (select secret <> 'test_only_not_a_real_provider_key_1234' from vault.secrets where id=old_secret), 'Vault must not persist plaintext';
  assert not has_function_privilege('authenticated','public.ocade_read_provider_key(uuid)','execute'), 'Customers must not decrypt keys';
  assert not has_function_privilege('anon','public.ocade_save_provider_key(uuid,text)','execute'), 'Anonymous key writes must be denied';
  assert not has_column_privilege('authenticated','public.ocade_provider_credentials','secret_id','select'), 'Secret identifiers are server-only';
  perform public.ocade_save_provider_key(owner_id, 'test_only_replacement_provider_key_5678');
  select secret_id into new_secret from public.ocade_provider_credentials where user_id=owner_id;
  assert old_secret<>new_secret and not exists(select 1 from vault.secrets where id=old_secret), 'Replacement must remove the old encrypted secret';
  assert public.ocade_provider_key_metadata(owner_id)->>'lastFour'='5678', 'Metadata must contain only the masked suffix';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('ocade_test.owner_id'),'role','authenticated')::text,true);
do $$ begin
  assert (select count(user_id)=1 from public.ocade_provider_credentials), 'Owner metadata must be visible';
end; $$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('ocade_test.other_id'),'role','authenticated')::text,true);
do $$ begin
  assert (select count(user_id)=0 from public.ocade_provider_credentials), 'Foreign metadata must be isolated';
end; $$;
reset role;
do $$ declare fixture_owner uuid:=current_setting('ocade_test.owner_id')::uuid; fixture_secret uuid;
begin
  select c.secret_id into fixture_secret from public.ocade_provider_credentials c where c.user_id=fixture_owner;
  perform public.ocade_delete_provider_key(fixture_owner);
  assert not exists(select 1 from vault.secrets s where s.id=fixture_secret), 'Revocation must remove its encrypted credential';
end; $$;
rollback;
select true as encrypted_round_trip_isolation_replacement_and_revocation_passed;
