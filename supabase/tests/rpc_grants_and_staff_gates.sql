-- RPC execute grants and caller gates.
-- 1. anon may execute no SECURITY DEFINER function in public or private. Trigger functions are
--    excluded: PostgREST cannot call them, and their EXECUTE grant is only checked when a trigger
--    is created, so a grant on one is not a client-reachable surface.
-- 2. authenticated keeps EXECUTE on has_role(uuid, app_role), which RLS policies call.
-- 3. A signed-in customer with no staff row is refused, with 42501, by every staff and owner RPC.
--    Each call passes real-looking arguments, so a refusal is the gate firing, not a bad call.
-- Precondition: run as the migration owner on a database where every file in supabase/migrations
-- is applied, because the owner RPCs (ocade_set_staff_usage_limits, ocade_owner_staff_limits)
-- come from those migrations. Do not run either supabase/tests file against production.
-- Everything here is rolled back.
begin;
do $$
declare
  f record;
  uid uuid := gen_random_uuid();
  other_uid uuid := gen_random_uuid();
  stmt text;
  n_ok boolean;
begin
  for f in
    select n.nspname, p.proname, p.oid
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and p.prosecdef
       and p.prorettype <> 'trigger'::regtype
  loop
    assert not has_function_privilege('anon', f.oid, 'EXECUTE'),
      format('anon may execute %I.%I', f.nspname, f.proname);
  end loop;

  assert has_function_privilege('authenticated', 'public.has_role(uuid,public.app_role)'::regprocedure, 'EXECUTE'),
    'authenticated must keep EXECUTE on has_role: RLS policies call it';

  perform set_config('request.jwt.claims',
    jsonb_build_object('role', 'authenticated', 'sub', uid, 'session_id', gen_random_uuid(), 'aal', 'aal1')::text, true);
  set local role authenticated;

  n_ok := public.has_role(uid, 'admin'::public.app_role);
  assert n_ok = false, 'a customer is not an admin';
  n_ok := public.has_role(other_uid, 'admin'::public.app_role);
  assert n_ok = false, 'a customer cannot ask about another account';

  foreach stmt in array array[
    'select * from public.ocade_case_conversations(gen_random_uuid())',
    'select public.ocade_case_open(gen_random_uuid(), ''a reason of some length'', 1, gen_random_uuid(), null)',
    'select public.ocade_staff_adjust_usage(gen_random_uuid(), ''chat'', ''session'', 1, ''a reason of some length'')',
    'select public.ocade_set_staff_usage_limits(gen_random_uuid(), 1, 1, 1, 1, 1)',
    'select * from public.ocade_owner_staff_limits()',
    'select * from public.ocade_read_service_controls()',
    'select public.ocade_staff_end_all_sessions(''a reason of some length'')',
    'select public.ocade_grant_entitlement(gen_random_uuid(), ''pro'', ''a reason of some length'', 1)',
    'select public.ocade_admin_remove_device(gen_random_uuid(), ''a reason of some length'')',
    'select public.ocade_set_service_control(''any'', true, ''a reason of some length'')'
  ] loop
    begin
      execute stmt;
      raise exception 'a signed-in customer was not refused: %', stmt;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin
    perform public.ocade_my_computers();
    raise exception 'anon could call ocade_my_computers';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$$;
rollback;
select true as rpc_grants_and_staff_gates_passed;
