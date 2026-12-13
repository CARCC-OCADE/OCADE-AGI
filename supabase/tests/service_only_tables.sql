-- Service-role-only tables: anon and authenticated (and PUBLIC) must get no access.
-- The list and the per-table decisions are in supabase/RLS_SERVICE_ONLY_TABLES.md; a table
-- that gains a client policy must leave this list and that document in the same change.
-- Behaviour is proven by switching role. A denied read or write raises 42501, whether the
-- cause is a missing table grant or row-level security with no policy. A read that returns
-- zero rows is also treated as no access. service_role is a positive control, so a broken
-- query cannot make the denials pass vacuously.
-- Run with psql as the migration owner on a database that holds the production schema.
-- Never run this against production itself: the insert probes are rolled back, but they are
-- real writes if a grant is wrong. Everything here is rolled back.
begin;
do $$
declare
  t text;
  r text;
  n bigint;
  tables text[] := array[
    'ocade_admin_actions', 'ocade_device_usage_keys', 'ocade_device_usage_leases',
    'ocade_generation_permits', 'ocade_mfa_recovery_attempts', 'ocade_mfa_recovery_codes',
    'ocade_offline_usage_allocations', 'ocade_offline_usage_events', 'ocade_push_subscriptions',
    'ocade_service_control_events', 'ocade_service_controls', 'ocade_staff',
    'ocade_staff_invites', 'ocade_support_cases', 'ocade_unlimited_grants',
    'ocade_usage_adjustments', 'ocade_model_registry', 'ocade_provider_usage'];
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  foreach t in array tables loop
    execute format('select count(*) from public.%I', t) into n;
  end loop;
  reset role;

  foreach r in array array['anon', 'authenticated'] loop
    perform set_config('request.jwt.claims',
      jsonb_build_object('role', r, 'sub', gen_random_uuid(), 'session_id', gen_random_uuid())::text, true);
    execute format('set local role %I', r);
    foreach t in array tables loop
      begin
        execute format('select count(*) from public.%I', t) into n;
        assert n = 0, format('%s as %s read %s rows', t, r, n);
      exception when insufficient_privilege then
        null;
      end;
      begin
        execute format('insert into public.%I default values', t);
        raise exception '% as % accepted a write', t, r;
      exception when insufficient_privilege then
        null;
      end;
    end loop;
    reset role;
  end loop;
end;
$$;
rollback;
select true as service_only_tables_passed;
