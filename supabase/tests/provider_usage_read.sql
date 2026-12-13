-- ocade_read_provider_usage(day): service_role only. Returns {provider: calls} for that UTC day,
-- and an empty object when nothing was counted. Other days are excluded. Clients get 42501.
-- Run as the migration owner on a database with every supabase/migrations file applied.
-- Never run against production. Everything here is rolled back.
begin;
do $$
declare
  d date := date '2099-01-01';
  usage jsonb;
begin
  assert not has_function_privilege('anon', 'public.ocade_read_provider_usage(date)'::regprocedure, 'EXECUTE'),
    'anon must not read provider usage';
  assert not has_function_privilege('authenticated', 'public.ocade_read_provider_usage(date)'::regprocedure, 'EXECUTE'),
    'a customer must not read provider usage';

  set local role service_role;
  usage := public.ocade_read_provider_usage(d);
  assert usage = '{}'::jsonb, 'an uncounted day must read as an empty object';
  reset role;

  insert into public.ocade_provider_usage (provider, day, calls) values
    ('google', d, 7), ('other', d, 2), ('google', d - 1, 99);

  set local role service_role;
  usage := public.ocade_read_provider_usage(d);
  assert usage = '{"google":7,"other":2}'::jsonb, 'only the requested day is returned';
  reset role;

  begin
    set local role service_role;
    perform public.ocade_read_provider_usage(null);
    raise exception 'a missing usage day was accepted';
  exception when check_violation then
    reset role;
  end;

  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.ocade_read_provider_usage(d);
    raise exception 'a customer read provider usage';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$$;
rollback;
select true as provider_usage_read_passed;
