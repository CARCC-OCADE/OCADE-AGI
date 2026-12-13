-- ocade_increment_provider_usage(provider, day): atomic per (provider, day). Each call adds one and
-- returns the new count. Providers and days are independent. Clients get 42501.
-- Run as the migration owner on a database with every supabase/migrations file applied.
-- Never run against production. Everything here is rolled back.
begin;
do $$
declare
  d date := date '2099-02-01';
  n bigint;
begin
  assert not has_function_privilege('anon', 'public.ocade_increment_provider_usage(text,date)'::regprocedure, 'EXECUTE'),
    'anon must not count provider calls';
  assert not has_function_privilege('authenticated', 'public.ocade_increment_provider_usage(text,date)'::regprocedure, 'EXECUTE'),
    'a customer must not count provider calls';

  set local role service_role;
  n := public.ocade_increment_provider_usage('google', d);
  assert n = 1, 'the first call must count 1';
  n := public.ocade_increment_provider_usage('google', d);
  assert n = 2, 'the second call must count 2';
  n := public.ocade_increment_provider_usage('other', d);
  assert n = 1, 'another provider counts separately';
  n := public.ocade_increment_provider_usage('google', d + 1);
  assert n = 1, 'the next UTC day counts separately';
  begin
    perform public.ocade_increment_provider_usage('   ', d);
    raise exception 'a blank provider was counted';
  exception when check_violation then
    null;
  end;
  reset role;

  assert (select calls from public.ocade_provider_usage where provider = 'google' and day = d) = 2,
    'the stored count must match the returned count';

  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.ocade_increment_provider_usage('google', d);
    raise exception 'a customer counted a provider call';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$$;
rollback;
select true as provider_usage_increment_passed;
