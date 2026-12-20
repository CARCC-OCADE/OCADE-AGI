-- Landing page waitlist and cookieless visit counts.
--  * ocade_waitlist: one row per email (case-insensitive). Row-level security is on with no policies, and
--    anon/authenticated have no table rights: the public can only call the two functions below.
--  * ocade_join_waitlist: validates the address, ignores repeats (double clicks, resubmits) and allows at
--    most 5 sign-ups per hour from one network (a daily salted hash of the address the Worker sees, never
--    the address itself).
--  * ocade_waitlist_count: the number of people, or null while it is 500 or fewer, so the page shows
--    nothing until the count is worth showing.
--  * ocade_visits: page views counted by the Worker, with no cookies and no IP address: the day, the page,
--    the referring site's host name, utm_source/medium/campaign and the visitor's country.

create table if not exists public.ocade_waitlist (
  id bigint generated always as identity primary key,
  email text not null check (length(email) between 6 and 254),
  source text check (source is null or length(source) <= 80),
  network text not null check (length(network) = 64),
  created_at timestamptz not null default now()
);
create unique index if not exists ocade_waitlist_email on public.ocade_waitlist (lower(email));
create index if not exists ocade_waitlist_network on public.ocade_waitlist (network, created_at);
alter table public.ocade_waitlist enable row level security;
revoke all on public.ocade_waitlist from public, anon, authenticated;

create or replace function public.ocade_join_waitlist(p_email text, p_source text, p_network text)
returns text language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if length(e) not between 6 and 254 or e !~ '^[^@\s<>"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then return 'invalid'; end if;
  if coalesce(p_network, '') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  if exists (select 1 from public.ocade_waitlist where lower(email) = e) then return 'ok'; end if;
  if (select count(*) from public.ocade_waitlist where network = p_network and created_at > now() - interval '1 hour') >= 5
    then return 'limited'; end if;
  insert into public.ocade_waitlist (email, source, network) values (e, left(nullif(btrim(p_source), ''), 80), p_network)
    on conflict do nothing;
  return 'ok';
end;
$$;
revoke all on function public.ocade_join_waitlist(text, text, text) from public;
grant execute on function public.ocade_join_waitlist(text, text, text) to anon, authenticated, service_role;

create or replace function public.ocade_waitlist_count()
returns integer language sql stable security definer set search_path = '' as $$
  select case when n > 500 then n::int end from (select count(*) as n from public.ocade_waitlist) c;
$$;
revoke all on function public.ocade_waitlist_count() from public;
grant execute on function public.ocade_waitlist_count() to anon, authenticated, service_role;

create table if not exists public.ocade_visits (
  id bigint generated always as identity primary key,
  day date not null default current_date,
  path text not null check (length(path) <= 64),
  referrer text check (referrer is null or length(referrer) <= 120),
  utm_source text check (utm_source is null or length(utm_source) <= 80),
  utm_medium text check (utm_medium is null or length(utm_medium) <= 80),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) <= 80),
  country text check (country is null or length(country) <= 2)
);
create index if not exists ocade_visits_day on public.ocade_visits (day);
alter table public.ocade_visits enable row level security;
revoke all on public.ocade_visits from public, anon, authenticated;

create or replace function public.ocade_record_visit(p_path text, p_referrer text, p_source text, p_medium text, p_campaign text, p_country text)
returns void language sql security definer set search_path = '' as $$
  insert into public.ocade_visits (path, referrer, utm_source, utm_medium, utm_campaign, country)
  select left(p_path, 64), left(nullif(p_referrer, ''), 120), left(nullif(p_source, ''), 80), left(nullif(p_medium, ''), 80),
    left(nullif(p_campaign, ''), 80), case when p_country ~ '^[A-Z]{2}$' then p_country end
  where p_path in ('/', '/terms', '/privacy', '/cookies', '/acceptable-use', '/disclaimer');
$$;
revoke all on function public.ocade_record_visit(text, text, text, text, text, text) from public;
grant execute on function public.ocade_record_visit(text, text, text, text, text, text) to anon, authenticated, service_role;

-- For the owner in the Supabase dashboard: visits per day and where they came from.
create or replace view public.ocade_visits_daily with (security_invoker = true) as
  select day, path, coalesce(utm_source, referrer, 'direct') as source, utm_campaign, country, count(*) as visits
  from public.ocade_visits group by 1, 2, 3, 4, 5;
revoke all on public.ocade_visits_daily from public, anon, authenticated;
