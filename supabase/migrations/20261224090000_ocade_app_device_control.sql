-- Device control: instant wake, stop and revoke everything, per-app rules, activity log, sign-in sessions, push
-- notifications, tasks that span devices, usage limits, shared skills, chat sync and data export.
-- Additive only: devices that are already connected keep working, and the pairing-code function stays until the
-- sign-in connection has replaced it for every user.

-- ---------- devices ----------
alter table public.ocade_app_devices add column if not exists wake text;
update public.ocade_app_devices set wake = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where wake is null;
alter table public.ocade_app_devices alter column wake set default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
alter table public.ocade_app_devices alter column wake set not null;
-- What the device last reported about itself: version, permissions, automations, skills.
alter table public.ocade_app_devices add column if not exists state jsonb not null default '{}'::jsonb;

-- ---------- tasks ----------
alter table public.ocade_app_tasks add column if not exists usage jsonb not null default '{}'::jsonb;
alter table public.ocade_app_tasks add column if not exists max_calls integer check (max_calls is null or max_calls between 1 and 400);
-- Never the person's mouse, keyboard or front window.
alter table public.ocade_app_tasks add column if not exists background boolean not null default false;
alter table public.ocade_app_tasks add column if not exists group_id uuid;
alter table public.ocade_app_tasks add column if not exists needs uuid[] not null default '{}';
create index if not exists ocade_app_tasks_group on public.ocade_app_tasks (group_id) where group_id is not null;
drop policy if exists "own tasks create" on public.ocade_app_tasks;
create policy "own tasks create" on public.ocade_app_tasks for insert with check (
  user_id = auth.uid() and status = 'queued' and log = '[]'::jsonb and result is null and usage = '{}'::jsonb
  and cardinality(needs) = 0
  and exists (select 1 from public.ocade_app_devices d
              where d.id = device_id and d.user_id = auth.uid() and d.revoked_at is null)
);

-- Tells a device at once that something changed. The message holds no task data: the device then asks the server
-- with its own token. Where Realtime is not installed the device's polling still finds the change.
create or replace function public.ocade_app_wake()
returns trigger language plpgsql security definer set search_path = '' as $$
declare topic text;
begin
  select 'ocade-' || d.wake into topic from public.ocade_app_devices d where d.id = new.device_id and d.revoked_at is null;
  if topic is not null then
    begin
      perform realtime.send(jsonb_build_object('task', new.id, 'status', new.status), 'wake', topic, false);
    exception when others then null; -- a missing or busy Realtime must never block the task itself
    end;
  end if;
  return null;
end;
$$;
drop trigger if exists ocade_app_wake_new on public.ocade_app_tasks;
create trigger ocade_app_wake_new after insert on public.ocade_app_tasks for each row execute function public.ocade_app_wake();
drop trigger if exists ocade_app_wake_change on public.ocade_app_tasks;
create trigger ocade_app_wake_change after update of status, answers on public.ocade_app_tasks for each row
  when (old.status is distinct from new.status and new.status in ('cancelled', 'done') or old.answers is null and new.answers is not null)
  execute function public.ocade_app_wake();

-- ---------- per-app rules ----------
create table if not exists public.ocade_app_rules (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  app text not null check (char_length(app) between 1 and 80),
  rule text not null check (rule in ('always', 'deny')),
  updated_at timestamptz not null default now(),
  primary key (user_id, app)
);
alter table public.ocade_app_rules enable row level security;
revoke all on public.ocade_app_rules from public, anon;
grant select, insert, update, delete on public.ocade_app_rules to authenticated;
drop policy if exists "own rules" on public.ocade_app_rules;
create policy "own rules" on public.ocade_app_rules for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- activity log ----------
create table if not exists public.ocade_app_activity (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  device text,
  kind text not null check (char_length(kind) <= 40),
  detail text not null default '' check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists ocade_app_activity_user on public.ocade_app_activity (user_id, id desc);
alter table public.ocade_app_activity enable row level security;
revoke all on public.ocade_app_activity from public, anon, authenticated;
grant select on public.ocade_app_activity to authenticated;
drop policy if exists "own activity" on public.ocade_app_activity;
create policy "own activity" on public.ocade_app_activity for select using (user_id = auth.uid());

create or replace function public.ocade_app_log_device()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.ocade_app_activity (user_id, device, kind, detail) values (new.user_id, new.name, 'device_connected', new.platform);
  elsif tg_op = 'DELETE' then
    -- When the whole account is being deleted its activity goes with it.
    if old.revoked_at is null and exists (select 1 from auth.users where id = old.user_id) then
      insert into public.ocade_app_activity (user_id, device, kind, detail) values (old.user_id, old.name, 'device_removed', old.platform);
    end if;
  elsif old.revoked_at is null and new.revoked_at is not null then
    insert into public.ocade_app_activity (user_id, device, kind, detail) values (new.user_id, new.name, 'device_removed', new.platform);
  end if;
  return null;
end;
$$;
drop trigger if exists ocade_app_log_device on public.ocade_app_devices;
create trigger ocade_app_log_device after insert or delete or update of revoked_at on public.ocade_app_devices
  for each row execute function public.ocade_app_log_device();

create or replace function public.ocade_app_log_task()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (old.status is distinct from new.status and new.status in ('done', 'failed', 'cancelled')) then
    insert into public.ocade_app_activity (user_id, device, kind, detail)
      select new.user_id, d.name, 'task_' || case when tg_op = 'INSERT' then 'sent' else new.status end, left(new.goal, 300)
        from public.ocade_app_devices d where d.id = new.device_id;
  end if;
  return null;
end;
$$;
drop trigger if exists ocade_app_log_task on public.ocade_app_tasks;
create trigger ocade_app_log_task after insert or update of status on public.ocade_app_tasks
  for each row execute function public.ocade_app_log_task();

create or replace function public.ocade_app_log_rule()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from auth.users where id = old.user_id) then
      insert into public.ocade_app_activity (user_id, kind, detail) values (old.user_id, 'rule_removed', old.app);
    end if;
  else
    insert into public.ocade_app_activity (user_id, kind, detail) values (new.user_id, 'rule_' || new.rule, new.app);
  end if;
  return null;
end;
$$;
drop trigger if exists ocade_app_log_rule on public.ocade_app_rules;
create trigger ocade_app_log_rule after insert or update or delete on public.ocade_app_rules
  for each row execute function public.ocade_app_log_rule();

-- ---------- stop, revoke, sessions ----------
create or replace function public.ocade_app_stop_all()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.ocade_app_tasks set status = 'cancelled', updated_at = now()
   where user_id = auth.uid() and status in ('queued', 'running');
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Every device, pending link, app rule and notification address of the account, at once.
create or replace function public.ocade_app_revoke_all()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  perform public.ocade_app_stop_all();
  update public.ocade_app_devices set revoked_at = now() where user_id = auth.uid() and revoked_at is null;
  get diagnostics n = row_count;
  delete from public.ocade_app_links where user_id = auth.uid();
  delete from public.ocade_app_pairing_codes where user_id = auth.uid();
  delete from public.ocade_app_rules where user_id = auth.uid();
  delete from public.ocade_app_push where user_id = auth.uid();
  insert into public.ocade_app_activity (user_id, kind, detail) values (auth.uid(), 'revoked_everything', n || ' devices');
  return n;
end;
$$;

-- Browsers and installed web apps signed in to this account.
create or replace function public.ocade_app_my_sessions()
returns table (id uuid, created_at timestamptz, last_seen timestamptz, agent text, current boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at), left(s.user_agent, 300),
         s.id::text = coalesce(auth.jwt() ->> 'session_id', '')
    from auth.sessions s where s.user_id = auth.uid() order by 3 desc limit 50;
$$;
create or replace function public.ocade_app_end_session(p_session uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  if found then insert into public.ocade_app_activity (user_id, kind) values (auth.uid(), 'session_ended'); end if;
  return found;
end;
$$;
-- False once this browser was signed out from another device, so it can leave at once instead of when its token ends.
create or replace function public.ocade_app_session_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.sessions s where s.id::text = auth.jwt() ->> 'session_id' and s.user_id = auth.uid());
$$;

-- ---------- push notifications ----------
create table if not exists public.ocade_app_push (
  endpoint text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists ocade_app_push_user on public.ocade_app_push (user_id);
alter table public.ocade_app_push enable row level security;
revoke all on public.ocade_app_push from public, anon, authenticated;

-- ---------- shared skills ----------
create table if not exists public.ocade_app_skills (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{16,40}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  skill jsonb not null check (length(skill::text) < 200000),
  created_at timestamptz not null default now()
);
alter table public.ocade_app_skills enable row level security;
revoke all on public.ocade_app_skills from public, anon, authenticated;
grant select, delete on public.ocade_app_skills to authenticated;
drop policy if exists "own skills" on public.ocade_app_skills;
create policy "own skills" on public.ocade_app_skills for select using (user_id = auth.uid());
drop policy if exists "own skills delete" on public.ocade_app_skills;
create policy "own skills delete" on public.ocade_app_skills for delete using (user_id = auth.uid());

-- ---------- chats on every device (off until the person turns it on) ----------
create table if not exists public.ocade_app_chats (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  data jsonb not null check (length(data::text) < 2000000),
  updated bigint not null,
  primary key (user_id, id)
);
alter table public.ocade_app_chats enable row level security;
revoke all on public.ocade_app_chats from public, anon;
grant select, insert, update, delete on public.ocade_app_chats to authenticated;
drop policy if exists "own chats" on public.ocade_app_chats;
create policy "own chats" on public.ocade_app_chats for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- crash reports: sent only by people who turned them on ----------
create table if not exists public.ocade_app_crashes (
  id bigint generated always as identity primary key,
  source text not null check (source in ('web', 'companion', 'android')),
  version text not null default '' check (char_length(version) <= 40),
  message text not null check (char_length(message) <= 2000),
  created_at timestamptz not null default now()
);
alter table public.ocade_app_crashes enable row level security;
revoke all on public.ocade_app_crashes from public, anon, authenticated;

-- ---------- download my data ----------
create or replace function public.ocade_app_my_data()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'account', (select jsonb_build_object('email', u.email, 'created_at', u.created_at) from auth.users u where u.id = auth.uid()),
    'plan', (select to_jsonb(a) - 'user_id' from public.ocade_app_accounts a where a.user_id = auth.uid()),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'platform', d.platform, 'created_at', d.created_at, 'last_seen', d.last_seen, 'revoked_at', d.revoked_at, 'state', d.state)), '[]') from public.ocade_app_devices d where d.user_id = auth.uid()),
    'tasks', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id' order by t.created_at), '[]') from public.ocade_app_tasks t where t.user_id = auth.uid()),
    'memory', (select coalesce(jsonb_agg(jsonb_build_object('text', m.text, 'created_at', m.created_at)), '[]') from public.ocade_app_memory m where m.user_id = auth.uid()),
    'connectors', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'url', x.url, 'created_at', x.created_at)), '[]') from public.ocade_app_connectors x where x.user_id = auth.uid()),
    'shares', (select coalesce(jsonb_agg(to_jsonb(s) - 'user_id'), '[]') from public.ocade_app_shares s where s.user_id = auth.uid()),
    'skills', (select coalesce(jsonb_agg(to_jsonb(k) - 'user_id'), '[]') from public.ocade_app_skills k where k.user_id = auth.uid()),
    'chats', (select coalesce(jsonb_agg(ch.data), '[]') from public.ocade_app_chats ch where ch.user_id = auth.uid()),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('app', r.app, 'rule', r.rule)), '[]') from public.ocade_app_rules r where r.user_id = auth.uid()),
    'activity', (select coalesce(jsonb_agg(to_jsonb(v) - 'user_id' order by v.id), '[]') from public.ocade_app_activity v where v.user_id = auth.uid()),
    'usage', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'calls', g.calls)), '[]') from public.ocade_app_usage g where g.user_id = auth.uid())
  ) end;
$$;

-- ---------- usage meter: device actions without a model (undo, saved skills, search) cost nothing ----------
create or replace function public.ocade_app_task_meter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare cost int := 1;
begin
  if new.user_id = public.ocade_app_user_id('ci-runner@ocade.in') then return new; end if;
  if coalesce((select (value ->> 'control')::boolean from public.ocade_app_settings where key = 'flags'), true) is false then
    raise exception 'control_disabled' using errcode = '42501';
  end if;
  if jsonb_typeof(new.scope) = 'array' and jsonb_array_length(new.scope) = 1 and new.scope ->> 0 like 'do:%'
     and new.scope ->> 0 <> 'do:race' then
    -- No model runs for these, so they are bounded by count instead.
    if (select count(*) from public.ocade_app_tasks where user_id = new.user_id and created_at > now() - interval '1 hour') >= 600 then
      raise exception 'task_limit' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.team then
    if coalesce((select (value ->> 'swarm')::boolean from public.ocade_app_settings where key = 'flags'), true) is false then
      raise exception 'swarm_disabled' using errcode = '42501';
    end if;
    cost := greatest(1, least(20, coalesce((select (value ->> 'swarm_cost')::int from public.ocade_app_settings where key = 'limits'), 4)));
  end if;
  if new.scope ->> 0 = 'do:race' then cost := 2; end if; -- two methods at once
  if not public.ocade_app_meter_spend(new.user_id, 'task', cost) then
    raise exception 'task_limit' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------- who may call what ----------
revoke all on function public.ocade_app_wake() from public, anon, authenticated;
revoke all on function public.ocade_app_log_device() from public, anon, authenticated;
revoke all on function public.ocade_app_log_task() from public, anon, authenticated;
revoke all on function public.ocade_app_log_rule() from public, anon, authenticated;
revoke all on function public.ocade_app_task_meter() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['ocade_app_stop_all()', 'ocade_app_revoke_all()', 'ocade_app_my_sessions()', 'ocade_app_end_session(uuid)',
                           'ocade_app_session_ok()', 'ocade_app_my_data()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
