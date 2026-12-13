-- SECURITY DEFINER EXECUTE grants after 20261213100400_revoke_security_definer_execute.sql.
-- 1. anon and authenticated may not execute the revoked set. PUBLIC is covered because both roles
--    inherit its grant, and has_function_privilege reports the effective privilege.
-- 2. service_role keeps EXECUTE on the revoked set, so the revoke removed no server access.
-- 3. authenticated keeps EXECUTE on the client and RLS surface in the keep set.
-- 4. Every named function must exist. to_regprocedure returns null for a missing name, and the
--    assert fails on it, so a renamed function cannot make these checks pass vacuously.
-- Run with psql as the migration owner on a database where every file in supabase/migrations is
-- applied. Do not run it against production. Everything here is rolled back.
begin;
do $$
declare
  revoked text[] := array['private.ocade_usage_unlimited(uuid)'];
  kept text[] := array[
    'public.has_role(uuid,public.app_role)',
    'public.ocade_my_usage()',
    'public.ocade_my_computers()',
    'public.ocade_revoke_my_computer(uuid)',
    'public.ocade_owner_staff_limits()',
    'public.ocade_set_staff_usage_limits(uuid,integer,integer,integer,integer,integer)'];
  sig text;
  fn regprocedure;
begin
  foreach sig in array revoked loop
    fn := to_regprocedure(sig);
    assert fn is not null, format('missing function %s', sig);
    assert not has_function_privilege('anon', fn, 'EXECUTE'), format('anon may execute %s', sig);
    assert not has_function_privilege('authenticated', fn, 'EXECUTE'), format('authenticated may execute %s', sig);
    assert has_function_privilege('service_role', fn, 'EXECUTE'), format('service_role lost EXECUTE on %s', sig);
  end loop;

  foreach sig in array kept loop
    fn := to_regprocedure(sig);
    assert fn is not null, format('missing function %s', sig);
    assert has_function_privilege('authenticated', fn, 'EXECUTE'), format('authenticated lost EXECUTE on %s', sig);
  end loop;
end;
$$;
rollback;
select true as security_definer_grants_passed;
