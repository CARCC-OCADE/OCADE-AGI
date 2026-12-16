-- ocade-app control plane: plans and usage windows, site-wide settings (feature flags, models, limits),
-- announcements, shared chat links, payments ledger, provider keys and terms acceptance.
-- Writes to settings, keys, payments and notices go only through the ocade-app Edge Function's admin routes,
-- which check the caller's staff permissions (public.ocade_my_staff) before using the service role.

-- ---------- accounts: plan, bonus usage, terms, first-run tour ----------
create table if not exists public.ocade_app_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  plan_until timestamptz,
  extra_chat integer not null default 0 check (extra_chat between 0 and 100000),
  extra_tasks integer not null default 0 check (extra_tasks between 0 and 100000),
  banned boolean not null default false,
  terms_version text,
  terms_at timestamptz,
  tour_done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.ocade_app_accounts enable row level security;
revoke all on public.ocade_app_accounts from public, anon, authenticated;
grant select on public.ocade_app_accounts to authenticated;
drop policy if exists "own account read" on public.ocade_app_accounts;
create policy "own account read" on public.ocade_app_accounts for select using (user_id = auth.uid());

-- ---------- site settings: flags, models, limits (readable by everyone, live over Realtime) ----------
create table if not exists public.ocade_app_settings (
  key text primary key check (key in ('flags', 'models', 'limits', 'terms')),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.ocade_app_settings enable row level security;
revoke all on public.ocade_app_settings from public, anon, authenticated;
grant select on public.ocade_app_settings to anon, authenticated;
drop policy if exists "settings read" on public.ocade_app_settings;
create policy "settings read" on public.ocade_app_settings for select using (true);
insert into public.ocade_app_settings (key, value) values
  ('flags', '{"online_chat":true,"offline_chat":true,"control":true,"swarm":true,"web_search":true,"voice":true,
              "attachments":true,"enhance":true,"share":true,"byok":true,"connectors":true,"canvas":true,"signups":true,
              "maintenance":false}'),
  ('models', '{"default":"gemini-3.5-flash-lite","choices":[
              {"id":"ocade","label":"OCADE","model":"gemini-3.5-flash-lite"},
              {"id":"ocade-pro","label":"OCADE Pro","model":"gemini-pro-latest"}]}'),
  ('limits', '{"window_minutes":388,"free":{"chat":28,"task":10},"pro":{"chat":100,"task":100}}'),
  ('terms', '{"version":"2026-12-17"}')
on conflict (key) do nothing;

-- ---------- usage windows ----------
create table if not exists public.ocade_app_meter (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('chat', 'task')),
  window_start timestamptz not null,
  used integer not null default 0,
  primary key (user_id, kind, window_start)
);
alter table public.ocade_app_meter enable row level security;
revoke all on public.ocade_app_meter from public, anon, authenticated;
grant select on public.ocade_app_meter to authenticated;
drop policy if exists "own meter read" on public.ocade_app_meter;
create policy "own meter read" on public.ocade_app_meter for select using (user_id = auth.uid());

-- Fixed windows of limits.window_minutes (6 h 28 min by default), counted from the Unix epoch.
create or replace function public.ocade_app_window()
returns timestamptz language sql stable set search_path = '' as $$
  select to_timestamp(floor(extract(epoch from now()) / w) * w)
    from (select greatest(10, coalesce((value ->> 'window_minutes')::int, 388)) * 60 as w
            from public.ocade_app_settings where key = 'limits') s;
$$;

create or replace function public.ocade_app_plan(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select case when a.plan = 'pro' and (a.plan_until is null or a.plan_until > now()) then 'pro' else 'free' end
                     from public.ocade_app_accounts a where a.user_id = p_user), 'free');
$$;

create or replace function public.ocade_app_limit(p_user uuid, p_kind text)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((s.value -> public.ocade_app_plan(p_user) ->> p_kind)::int, 0)
       + coalesce((select case p_kind when 'chat' then a.extra_chat else a.extra_tasks end
                     from public.ocade_app_accounts a where a.user_id = p_user), 0)
    from public.ocade_app_settings s where s.key = 'limits';
$$;

-- One atomic increment in the current window; false once the window is spent.
create or replace function public.ocade_app_meter_spend(p_user uuid, p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if exists (select 1 from public.ocade_app_accounts where user_id = p_user and banned) then return false; end if;
  insert into public.ocade_app_meter as m (user_id, kind, window_start, used)
    select p_user, p_kind, public.ocade_app_window(), 1 where public.ocade_app_limit(p_user, p_kind) > 0
  on conflict (user_id, kind, window_start) do update set used = m.used + 1
    where m.used < public.ocade_app_limit(p_user, p_kind)
  returning used into n;
  return n is not null;
end;
$$;
revoke all on function public.ocade_app_meter_spend(uuid, text) from public, anon, authenticated;
grant execute on function public.ocade_app_meter_spend(uuid, text) to service_role;

-- Gives back one unit when a request failed before the model answered.
create or replace function public.ocade_app_meter_refund(p_user uuid, p_kind text)
returns void language sql security definer set search_path = '' as $$
  update public.ocade_app_meter set used = greatest(0, used - 1)
   where user_id = p_user and kind = p_kind and window_start = public.ocade_app_window();
$$;
revoke all on function public.ocade_app_meter_refund(uuid, text) from public, anon, authenticated;
grant execute on function public.ocade_app_meter_refund(uuid, text) to service_role;

-- What the signed-in person sees on their usage meter.
create or replace function public.ocade_app_my_usage()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plan', public.ocade_app_plan(auth.uid()),
    'window_start', public.ocade_app_window(),
    'window_end', public.ocade_app_window() + make_interval(mins => coalesce((s.value ->> 'window_minutes')::int, 388)),
    'chat', jsonb_build_object('used', coalesce((select used from public.ocade_app_meter where user_id = auth.uid() and kind = 'chat'
                                                   and window_start = public.ocade_app_window()), 0),
                               'limit', public.ocade_app_limit(auth.uid(), 'chat')),
    'task', jsonb_build_object('used', coalesce((select used from public.ocade_app_meter where user_id = auth.uid() and kind = 'task'
                                                   and window_start = public.ocade_app_window()), 0),
                               'limit', public.ocade_app_limit(auth.uid(), 'task')))
    from public.ocade_app_settings s where s.key = 'limits' and auth.uid() is not null;
$$;
revoke all on function public.ocade_app_my_usage() from public, anon;
grant execute on function public.ocade_app_my_usage() to authenticated;

-- Every new OCADE Control task spends one task from the window, whoever inserts it (browser or Companion).
-- The CI account is bounded by the Edge Function's own daily cap instead.
create or replace function public.ocade_app_task_meter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id = public.ocade_app_user_id('ci-runner@ocade.in') then return new; end if;
  if coalesce((select (value ->> 'control')::boolean from public.ocade_app_settings where key = 'flags'), true) is false then
    raise exception 'control_disabled' using errcode = '42501';
  end if;
  if not public.ocade_app_meter_spend(new.user_id, 'task') then
    raise exception 'task_limit' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists ocade_app_task_meter on public.ocade_app_tasks;
create trigger ocade_app_task_meter before insert on public.ocade_app_tasks
  for each row execute function public.ocade_app_task_meter();

-- ---------- terms and the first-run tour ----------
create or replace function public.ocade_app_accept_terms(p_version text)
returns void language sql security definer set search_path = '' as $$
  insert into public.ocade_app_accounts (user_id, terms_version, terms_at)
    select auth.uid(), left(p_version, 40), now() where auth.uid() is not null
  on conflict (user_id) do update set terms_version = excluded.terms_version, terms_at = excluded.terms_at;
$$;
create or replace function public.ocade_app_tour_done()
returns void language sql security definer set search_path = '' as $$
  insert into public.ocade_app_accounts (user_id, tour_done) select auth.uid(), true where auth.uid() is not null
  on conflict (user_id) do update set tour_done = true;
$$;
revoke all on function public.ocade_app_accept_terms(text) from public, anon;
revoke all on function public.ocade_app_tour_done() from public, anon;
grant execute on function public.ocade_app_accept_terms(text) to authenticated;
grant execute on function public.ocade_app_tour_done() to authenticated;

-- ---------- announcements ----------
create table if not exists public.ocade_app_notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 2000),
  level text not null default 'info' check (level in ('info', 'update', 'warning')),
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
alter table public.ocade_app_notices enable row level security;
revoke all on public.ocade_app_notices from public, anon, authenticated;
grant select on public.ocade_app_notices to authenticated;
drop policy if exists "notices read" on public.ocade_app_notices;
create policy "notices read" on public.ocade_app_notices for select to authenticated
  using (expires_at is null or expires_at > now());

-- ---------- shared chat links (public read goes through the Edge Function) ----------
create table if not exists public.ocade_app_shares (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{16,40}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Chat' check (char_length(title) <= 200),
  messages jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.ocade_app_shares enable row level security;
revoke all on public.ocade_app_shares from public, anon, authenticated;
grant select, delete on public.ocade_app_shares to authenticated;
drop policy if exists "own shares" on public.ocade_app_shares;
create policy "own shares" on public.ocade_app_shares for select using (user_id = auth.uid());
drop policy if exists "own shares delete" on public.ocade_app_shares;
create policy "own shares delete" on public.ocade_app_shares for delete using (user_id = auth.uid());

-- ---------- payments ledger (a payment provider's webhook or the owner records rows) ----------
create table if not exists public.ocade_app_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  email text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'paid' check (status in ('paid', 'refunded', 'failed', 'cancelled')),
  plan text,
  provider text not null default 'manual',
  provider_ref text,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  refunded_at timestamptz
);
alter table public.ocade_app_payments enable row level security;
revoke all on public.ocade_app_payments from public, anon, authenticated;
grant select on public.ocade_app_payments to authenticated;
drop policy if exists "own payments" on public.ocade_app_payments;
create policy "own payments" on public.ocade_app_payments for select using (user_id = auth.uid());

-- ---------- model provider keys (service role only; secrets are AES-GCM encrypted by the Edge Function) ----------
create table if not exists public.ocade_app_keys (
  id uuid primary key default gen_random_uuid(),
  owner uuid references auth.users (id) on delete cascade, -- null: a site key the owner added; else the person's own key (BYOK)
  provider text not null check (provider in ('gemini', 'openai', 'anthropic', 'xai', 'openrouter', 'groq', 'deepseek', 'mistral', 'custom')),
  base_url text check (base_url is null or base_url ~ '^https://'),
  model text check (model is null or char_length(model) <= 120),
  label text,
  secret text not null,
  last_four text not null,
  enabled boolean not null default true,
  status text,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists ocade_app_keys_one_byok on public.ocade_app_keys (owner) where owner is not null;
alter table public.ocade_app_keys enable row level security;
revoke all on public.ocade_app_keys from public, anon, authenticated;

-- ---------- live updates ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.ocade_app_settings; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.ocade_app_notices; exception when duplicate_object then null; end;
  end if;
end $$;

revoke all on function public.ocade_app_plan(uuid) from public, anon, authenticated;
revoke all on function public.ocade_app_limit(uuid, text) from public, anon, authenticated;
revoke all on function public.ocade_app_task_meter() from public, anon, authenticated;

-- ---------- dashboard audit trail (append-only; written by the Edge Function for every admin change) ----------
create table if not exists public.ocade_app_audit (
  id bigint generated always as identity primary key,
  actor uuid,
  target uuid,
  action text not null check (char_length(action) <= 60),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.ocade_app_audit enable row level security;
revoke all on public.ocade_app_audit from public, anon, authenticated;
create or replace function public.ocade_app_audit_frozen()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'The audit trail cannot be changed.'; end;
$$;
drop trigger if exists ocade_app_audit_frozen on public.ocade_app_audit;
create trigger ocade_app_audit_frozen before update or delete on public.ocade_app_audit
  for each statement execute function public.ocade_app_audit_frozen();

-- ---------- form fill: an agent asks the person for a form's details in a side panel ----------
alter table public.ocade_app_tasks add column if not exists form jsonb;
alter table public.ocade_app_tasks add column if not exists answers jsonb;
-- The person answers only their own task's open form; nothing else on the task can change this way.
create or replace function public.ocade_app_answer_form(p_task uuid, p_answers jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 100000 then
    raise exception 'bad_answers' using errcode = '22023';
  end if;
  update public.ocade_app_tasks set answers = p_answers, updated_at = now()
   where id = p_task and user_id = auth.uid() and form is not null and status = 'running';
  return found;
end;
$$;
revoke all on function public.ocade_app_answer_form(uuid, jsonb) from public, anon;
grant execute on function public.ocade_app_answer_form(uuid, jsonb) to authenticated;

-- ---------- steering: the person changes a running task's instructions; the next step reads them ----------
alter table public.ocade_app_tasks add column if not exists steer text[] not null default '{}';
create or replace function public.ocade_app_steer(p_task uuid, p_text text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_text is null or length(btrim(p_text)) = 0 or length(p_text) > 2000 then
    raise exception 'bad_text' using errcode = '22023';
  end if;
  update public.ocade_app_tasks set steer = array_append(steer, btrim(p_text)), updated_at = now()
   where id = p_task and user_id = auth.uid() and status in ('queued', 'running') and cardinality(steer) < 20;
  return found;
end;
$$;
revoke all on function public.ocade_app_steer(uuid, text) from public, anon;
grant execute on function public.ocade_app_steer(uuid, text) to authenticated;
