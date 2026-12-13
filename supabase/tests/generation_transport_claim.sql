-- ocade_claim_generation_transport: one claim per reserved permit, bound to its exact identity.
-- Customers and anonymous callers must be refused with 42501.
-- Run as the migration owner on a database with every supabase/migrations file applied.
-- Never run against production. Everything here is rolled back.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  pid uuid;
begin
  insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data, created_at)
    values (u, u::text || '@claim-fixture.invalid', '{}', '{}', now() - interval '1 day');
  insert into public.ocade_generation_permits (user_id, idempotency_key, generation_id, surface, tier, status,
      reserved_hundredths, session_limit_hundredths, session_window_start, session_reset_at,
      week_window_start, week_reset_at, expires_at)
    values (u, 'claim-1', 'claim-1', 'chat', 'free', 'reserved', 100, 100000,
      now(), now() + interval '388 minutes', now(), now() + interval '7 days', now() + interval '30 minutes')
    returning id into pid;

  assert not has_function_privilege('anon', 'public.ocade_claim_generation_transport(uuid,uuid,text,text,text)'::regprocedure, 'EXECUTE'),
    'anon must not claim a transport';
  assert not has_function_privilege('authenticated', 'public.ocade_claim_generation_transport(uuid,uuid,text,text,text)'::regprocedure, 'EXECUTE'),
    'a customer must not claim a transport';

  assert not public.ocade_claim_generation_transport(u, pid, 'other-generation', 'claim-1', 'chat'),
    'a different generation must not claim this permit';
  assert not public.ocade_claim_generation_transport(u, pid, 'claim-1', 'claim-1', 'jarvis'),
    'a different surface must not claim this permit';
  assert not public.ocade_claim_generation_transport(u, pid, 'claim-1', 'not-this-key', 'chat'),
    'a different idempotency key must not claim this permit';
  assert not public.ocade_claim_generation_transport(gen_random_uuid(), pid, 'claim-1', 'claim-1', 'chat'),
    'a different user must not claim this permit';

  assert public.ocade_claim_generation_transport(u, pid, 'claim-1', 'claim-1', 'chat'),
    'the matching permit must be claimed once';
  assert not public.ocade_claim_generation_transport(u, pid, 'claim-1', 'claim-1', 'chat'),
    'a retry must not claim the same permit twice';

  update public.ocade_generation_permits set transport_claimed_at = null, expires_at = now() - interval '1 second'
   where id = pid;
  assert not public.ocade_claim_generation_transport(u, pid, 'claim-1', 'claim-1', 'chat'),
    'an expired reservation must not be claimed';

  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', u)::text, true);
  set local role authenticated;
  begin
    perform public.ocade_claim_generation_transport(u, pid, 'claim-1', 'claim-1', 'chat');
    raise exception 'a customer claimed a transport';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$$;
rollback;
select true as generation_transport_claim_passed;
