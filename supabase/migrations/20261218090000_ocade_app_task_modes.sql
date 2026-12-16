-- OCADE Control task modes, Swarm pricing and key lifecycle.
--  * permission: how freely the agent acts. ask = confirm each risky step, auto = confirm only irreversible
--    steps (the default), full = no confirmations inside the task's scope.
--  * scope: the apps the person allowed with @ (null = the whole computer). Outside it the agent must ask.
--  * A Swarm task runs several agents at once, so it spends more of the window: limits.swarm_cost units
--    (default 4) instead of 1.
--  * Keys get an expiry date and a cool-down after a rate limit, so rotation skips them until they recover;
--    people may keep several of their own keys (up to 10), one per provider and label.

alter table public.ocade_app_tasks add column if not exists permission text not null default 'auto';
alter table public.ocade_app_tasks drop constraint if exists ocade_app_tasks_permission_check;
alter table public.ocade_app_tasks add constraint ocade_app_tasks_permission_check check (permission in ('ask', 'auto', 'full'));
alter table public.ocade_app_tasks add column if not exists scope jsonb;
alter table public.ocade_app_tasks drop constraint if exists ocade_app_tasks_scope_check;
alter table public.ocade_app_tasks add constraint ocade_app_tasks_scope_check
  check (scope is null or (jsonb_typeof(scope) = 'array' and jsonb_array_length(scope) between 1 and 20 and length(scope::text) < 2000));

-- Spends p_units at once, all or nothing.
create or replace function public.ocade_app_meter_spend(p_user uuid, p_kind text, p_units int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_units < 1 or p_units > 50 then return false; end if;
  if exists (select 1 from public.ocade_app_accounts where user_id = p_user and banned) then return false; end if;
  insert into public.ocade_app_meter as m (user_id, kind, window_start, used)
    select p_user, p_kind, public.ocade_app_window(), p_units where public.ocade_app_limit(p_user, p_kind) >= p_units
  on conflict (user_id, kind, window_start) do update set used = m.used + p_units
    where m.used + p_units <= public.ocade_app_limit(p_user, p_kind)
  returning used into n;
  return n is not null;
end;
$$;
revoke all on function public.ocade_app_meter_spend(uuid, text, int) from public, anon, authenticated;
grant execute on function public.ocade_app_meter_spend(uuid, text, int) to service_role;

create or replace function public.ocade_app_meter_spend(p_user uuid, p_kind text)
returns boolean language sql security definer set search_path = '' as $$
  select public.ocade_app_meter_spend(p_user, p_kind, 1);
$$;

create or replace function public.ocade_app_task_meter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare cost int := 1;
begin
  if new.user_id = public.ocade_app_user_id('ci-runner@ocade.in') then return new; end if;
  if coalesce((select (value ->> 'control')::boolean from public.ocade_app_settings where key = 'flags'), true) is false then
    raise exception 'control_disabled' using errcode = '42501';
  end if;
  if new.team then
    if coalesce((select (value ->> 'swarm')::boolean from public.ocade_app_settings where key = 'flags'), true) is false then
      raise exception 'swarm_disabled' using errcode = '42501';
    end if;
    cost := greatest(1, least(20, coalesce((select (value ->> 'swarm_cost')::int from public.ocade_app_settings where key = 'limits'), 4)));
  end if;
  if not public.ocade_app_meter_spend(new.user_id, 'task', cost) then
    raise exception 'task_limit' using errcode = '42501';
  end if;
  return new;
end;
$$;

update public.ocade_app_settings set value = value || '{"swarm_cost": 4}'::jsonb
 where key = 'limits' and not value ? 'swarm_cost';

alter table public.ocade_app_keys add column if not exists expires_at timestamptz;
alter table public.ocade_app_keys add column if not exists cooldown_until timestamptz;
drop index if exists public.ocade_app_keys_one_byok;
create unique index if not exists ocade_app_keys_byok_label on public.ocade_app_keys (owner, provider, coalesce(label, ''), last_four) where owner is not null;

-- At most ten keys per person, checked where keys are written (the Edge Function) and here as a backstop.
create or replace function public.ocade_app_keys_cap()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner is not null and (select count(*) from public.ocade_app_keys where owner = new.owner) >= 10 then
    raise exception 'too_many_keys' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists ocade_app_keys_cap on public.ocade_app_keys;
create trigger ocade_app_keys_cap before insert on public.ocade_app_keys for each row execute function public.ocade_app_keys_cap();

-- The apps and windows open on a device, reported by its Companion on each poll, for the @ menu.
alter table public.ocade_app_devices add column if not exists apps jsonb;
