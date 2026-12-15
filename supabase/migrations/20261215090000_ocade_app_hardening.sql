-- ocade-app hardening: an atomic daily call counter, and a fixed-window rate limit for
-- the unauthenticated register route. Both are called only by the Edge Function's service role.

-- Counts one model call against the user's UTC day in a single statement, so parallel
-- requests cannot both pass the last free call. Returns null once the day is spent.
create or replace function public.ocade_app_spend(p_user uuid, p_limit int)
returns boolean language sql security definer set search_path = '' as $$
  insert into public.ocade_app_usage as u (user_id, day, calls)
    select p_user, (now() at time zone 'utc')::date, 1 where p_limit > 0
  on conflict (user_id, day) do update set calls = u.calls + 1 where u.calls < p_limit
  returning true;
$$;
revoke all on function public.ocade_app_spend(uuid, int) from public, anon, authenticated;
grant execute on function public.ocade_app_spend(uuid, int) to service_role;

create table if not exists public.ocade_app_rate (
  bucket text primary key,
  started timestamptz not null default now(),
  hits int not null default 1
);
alter table public.ocade_app_rate enable row level security;
revoke all on public.ocade_app_rate from public, anon, authenticated;

-- One hour window per bucket, counted from its first hit; true while within p_limit.
create or replace function public.ocade_app_rate(p_bucket text, p_limit int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.ocade_app_rate where started < now() - interval '1 hour';
  insert into public.ocade_app_rate (bucket) values (p_bucket)
    on conflict (bucket) do update set hits = public.ocade_app_rate.hits + 1 returning hits into n;
  return n <= p_limit;
end;
$$;
revoke all on function public.ocade_app_rate(text, int) from public, anon, authenticated;
grant execute on function public.ocade_app_rate(text, int) to service_role;
