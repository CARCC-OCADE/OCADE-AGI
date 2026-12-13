-- ocade_account_unlimited: service_role only. Owners report 'owner'; everyone else gets no row.
-- Clients (anon, authenticated) must be refused with 42501, not get an empty answer.
-- Run as the migration owner on a database with every supabase/migrations file applied.
-- Never run against production. Everything here is rolled back.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  plain_id uuid := gen_random_uuid();
  r record;
begin
  insert into public.ocade_staff(user_id, role) values (owner_id, 'primary_owner');

  assert not has_function_privilege('anon', 'public.ocade_account_unlimited(uuid)'::regprocedure, 'EXECUTE'),
    'anon must not look up unlimited access';
  assert not has_function_privilege('authenticated', 'public.ocade_account_unlimited(uuid)'::regprocedure, 'EXECUTE'),
    'a customer must not look up another account';

  set local role service_role;
  select * into r from public.ocade_account_unlimited(owner_id) limit 1;
  assert r.why = 'owner', 'an owner must report owner';
  assert not exists (select 1 from public.ocade_account_unlimited(plain_id)), 'an ordinary account has no unlimited access';
  reset role;

  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', plain_id)::text, true);
  set local role authenticated;
  begin
    perform 1 from public.ocade_account_unlimited(owner_id);
    raise exception 'a customer could look up an owner';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$$;
rollback;
select true as account_unlimited_lookup_passed;
