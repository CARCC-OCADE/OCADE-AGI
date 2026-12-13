-- ocade_finalize_generation_permit: charges once, and only a permit whose transport was claimed.
-- Customers and anonymous callers must be refused with 42501.
-- Run as the migration owner on a database with every supabase/migrations file applied.
-- Never run against production. Everything here is rolled back.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  pid uuid;
  charged bigint;
  done boolean;
begin
  insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data, created_at)
    values (u, u::text || '@finalize-fixture.invalid', '{}', '{}', now() - interval '1 day');
  insert into public.ocade_generation_permits (user_id, idempotency_key, generation_id, surface, tier, status,
      reserved_hundredths, session_limit_hundredths, session_window_start, session_reset_at,
      week_window_start, week_reset_at, expires_at)
    values (u, 'final-1', 'final-1', 'chat', 'free', 'reserved', 100, 100000,
      now(), now() + interval '388 minutes', now(), now() + interval '7 days', now() + interval '30 minutes')
    returning id into pid;

  assert not has_function_privilege('anon', 'public.ocade_finalize_generation_permit(uuid,text,bigint)'::regprocedure, 'EXECUTE'),
    'anon must not finalize a permit';
  assert not has_function_privilege('authenticated', 'public.ocade_finalize_generation_permit(uuid,text,bigint)'::regprocedure, 'EXECUTE'),
    'a customer must not finalize a permit';

  done := public.ocade_finalize_generation_permit(u, 'final-1', 100);
  assert done = false, 'a permit whose transport was never claimed must not be charged';
  assert (select charged_hundredths is null from public.ocade_generation_permits where id = pid),
    'an unclaimed permit must stay uncharged';

  assert public.ocade_claim_generation_transport(u, pid, 'final-1', 'final-1', 'chat'), 'claim first';
  done := public.ocade_finalize_generation_permit(u, 'final-1', 100);
  assert done = true, 'the claimed permit must settle';
  done := public.ocade_finalize_generation_permit(u, 'final-1', 100);
  assert done = false, 'a second settlement must be a no-op';

  select g.charged_hundredths into charged from public.ocade_generation_permits g where g.id = pid;
  assert charged = 100, 'the permit must be charged exactly once';

  assert (select status from public.ocade_generation_permits where id = pid) = 'succeeded',
    'a settled permit is succeeded';

  begin
    perform public.ocade_finalize_generation_permit(u, 'final-1', -1);
    raise exception 'a negative charge was accepted';
  exception when check_violation then
    null;
  end;
end;
$$;
rollback;
select true as generation_permit_finalize_passed;
