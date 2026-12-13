-- Model registry and per-provider daily call counters for ocade-intelligence.
-- The registry is owner config: one singleton JSON document that the edge function reads per
-- request. The counters are per provider and per UTC day, so a provider's project quota is
-- counted once across every request. Both tables are service-only: no client privilege, no
-- policy, and the RPCs are granted to service_role alone. Idempotent throughout.
create table if not exists public.ocade_model_registry (
  id smallint primary key default 1 check (id = 1),
  document jsonb not null check (jsonb_typeof(document) = 'object' and pg_column_size(document) <= 65536),
  updated_at timestamp with time zone not null default statement_timestamp()
);

create table if not exists public.ocade_provider_usage (
  provider text not null check (char_length(provider) between 1 and 64),
  day date not null,
  calls bigint not null default 0 check (calls >= 0),
  updated_at timestamp with time zone not null default statement_timestamp(),
  primary key (provider, day)
);

alter table public.ocade_model_registry enable row level security;
alter table public.ocade_provider_usage enable row level security;
revoke all on public.ocade_model_registry, public.ocade_provider_usage from public, anon, authenticated;
grant select, insert, update, delete on public.ocade_model_registry, public.ocade_provider_usage to service_role;

-- NULL when no registry is stored; the edge function then keeps the pinned catalogue.
create or replace function public.ocade_read_model_registry()
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select r.document from public.ocade_model_registry as r where r.id = 1;
$function$;

create or replace function public.ocade_read_provider_usage(p_day date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if p_day is null then
    raise exception 'a usage day is required' using errcode = 'check_violation';
  end if;
  return (
    select coalesce(jsonb_object_agg(u.provider, u.calls), '{}'::jsonb)
      from public.ocade_provider_usage as u
     where u.day = p_day
  );
end;
$function$;

-- Atomic per (provider, day). Returns the count after this call.
create or replace function public.ocade_increment_provider_usage(p_provider text, p_day date)
returns bigint
language plpgsql security definer set search_path = ''
as $function$
declare
  v_calls bigint;
begin
  if p_provider is null or char_length(btrim(p_provider)) not between 1 and 64 or p_day is null then
    raise exception 'a provider and a usage day are required' using errcode = 'check_violation';
  end if;
  insert into public.ocade_provider_usage as u (provider, day, calls, updated_at)
  values (btrim(p_provider), p_day, 1, statement_timestamp())
  on conflict (provider, day) do update
    set calls = u.calls + 1, updated_at = statement_timestamp()
  returning u.calls into v_calls;
  return v_calls;
end;
$function$;

revoke all on function public.ocade_read_model_registry() from public, anon, authenticated;
revoke all on function public.ocade_read_provider_usage(date) from public, anon, authenticated;
revoke all on function public.ocade_increment_provider_usage(text, date) from public, anon, authenticated;
grant execute on function public.ocade_read_model_registry() to service_role;
grant execute on function public.ocade_read_provider_usage(date) to service_role;
grant execute on function public.ocade_increment_provider_usage(text, date) to service_role;
