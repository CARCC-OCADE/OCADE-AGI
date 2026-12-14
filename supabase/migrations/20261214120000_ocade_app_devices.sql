-- Web app chat quota, paired computers (tray Companion) and the tasks sent to them.
-- Browsers read their own rows through RLS; every device-side write goes through the
-- ocade-app Edge Function with the service role, authenticated by a hashed device token.

create table if not exists public.ocade_app_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  platform text not null check (char_length(platform) between 1 and 40),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  revoked_at timestamptz
);
create index if not exists ocade_app_devices_user on public.ocade_app_devices (user_id);

create table if not exists public.ocade_app_pairing_codes (
  code_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes'
);

create table if not exists public.ocade_app_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null references public.ocade_app_devices (id) on delete cascade,
  goal text not null check (char_length(goal) between 1 and 4000),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  log jsonb not null default '[]'::jsonb,
  result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ocade_app_tasks_device on public.ocade_app_tasks (device_id, status, created_at);

create table if not exists public.ocade_app_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  calls integer not null default 0,
  primary key (user_id, day)
);

alter table public.ocade_app_devices enable row level security;
alter table public.ocade_app_pairing_codes enable row level security;
alter table public.ocade_app_tasks enable row level security;
alter table public.ocade_app_usage enable row level security;

drop policy if exists "own devices read" on public.ocade_app_devices;
create policy "own devices read" on public.ocade_app_devices for select using (user_id = auth.uid());
drop policy if exists "own devices revoke" on public.ocade_app_devices;
create policy "own devices revoke" on public.ocade_app_devices for delete using (user_id = auth.uid());

drop policy if exists "own tasks read" on public.ocade_app_tasks;
create policy "own tasks read" on public.ocade_app_tasks for select using (user_id = auth.uid());
drop policy if exists "own tasks create" on public.ocade_app_tasks;
create policy "own tasks create" on public.ocade_app_tasks for insert with check (
  user_id = auth.uid() and status = 'queued' and log = '[]'::jsonb and result is null
  and exists (select 1 from public.ocade_app_devices d
              where d.id = device_id and d.user_id = auth.uid() and d.revoked_at is null)
);

drop policy if exists "own usage read" on public.ocade_app_usage;
create policy "own usage read" on public.ocade_app_usage for select using (user_id = auth.uid());

-- Cancelling is the only browser-side change to a task.
create or replace function public.ocade_app_cancel_task(p_task uuid)
returns void language sql security definer set search_path = public as $$
  update public.ocade_app_tasks set status = 'cancelled', updated_at = now()
  where id = p_task and user_id = auth.uid() and status in ('queued', 'running');
$$;

-- A one-time code the tray Companion exchanges for a device token. Only its hash is stored.
create or replace function public.ocade_app_pairing_code()
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_code text := upper(substr(translate(encode(gen_random_bytes(12), 'base64'), '+/=0O1IL', ''), 1, 8));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.ocade_app_pairing_codes where user_id = auth.uid() or expires_at < now();
  insert into public.ocade_app_pairing_codes (code_hash, user_id)
    values (encode(digest(v_code, 'sha256'), 'hex'), auth.uid());
  return v_code;
end;
$$;

revoke all on function public.ocade_app_pairing_code() from public, anon;
grant execute on function public.ocade_app_pairing_code() to authenticated;
revoke all on function public.ocade_app_cancel_task(uuid) from public, anon;
grant execute on function public.ocade_app_cancel_task(uuid) to authenticated;

-- The ocade-app function finds its CI user by email without paging the Auth admin API.
create or replace function public.ocade_app_user_id(p_email text)
returns uuid language sql stable security definer set search_path = auth, public as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1;
$$;
revoke all on function public.ocade_app_user_id(text) from public, anon, authenticated;
grant execute on function public.ocade_app_user_id(text) to service_role;
