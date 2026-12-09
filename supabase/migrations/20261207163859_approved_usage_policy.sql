-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207163859
-- name: approved_usage_policy
-- ---- BEGIN STATEMENTS ----
-- Owner-approved Free/Pro policy, independent online and offline budgets.
create table public.ocade_staff_usage_limits (
  user_id uuid primary key references public.ocade_staff(user_id) on delete cascade,
  chat_session_limit integer not null check(chat_session_limit between 0 and 1000000),
  work_session_limit integer not null check(work_session_limit between 0 and 1000000),
  shared_session_limit integer check(shared_session_limit between 0 and 1000000),
  weekly_limit integer check(weekly_limit between 0 and 1000000),
  offline_session_limit integer check(offline_session_limit between 0 and 1000000),
  updated_at timestamptz not null default now()
);
alter table public.ocade_staff_usage_limits enable row level security;
revoke all on public.ocade_staff_usage_limits from public, anon, authenticated;
grant select on public.ocade_staff_usage_limits to authenticated;
grant all on public.ocade_staff_usage_limits to service_role;
create policy own_staff_limits on public.ocade_staff_usage_limits for select to authenticated using(user_id=(select auth.uid()));

create function public.ocade_set_staff_usage_limits(target_user uuid, chat_session integer,
  work_session integer, shared_session integer, weekly integer, offline_session integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.ocade_staff s where s.user_id=auth.uid()
    and s.role in ('primary_owner','backup_owner')) then
    raise exception 'Owner authorization required' using errcode='insufficient_privilege';
  end if;
  insert into public.ocade_staff_usage_limits(user_id,chat_session_limit,work_session_limit,
    shared_session_limit,weekly_limit,offline_session_limit)
    values(target_user,chat_session,work_session,shared_session,weekly,offline_session)
    on conflict(user_id) do update set chat_session_limit=excluded.chat_session_limit,
      work_session_limit=excluded.work_session_limit,shared_session_limit=excluded.shared_session_limit,
      weekly_limit=excluded.weekly_limit,offline_session_limit=excluded.offline_session_limit,updated_at=now();
end;
$$;
revoke all on function public.ocade_set_staff_usage_limits(uuid,integer,integer,integer,integer,integer) from public,anon;
grant execute on function public.ocade_set_staff_usage_limits(uuid,integer,integer,integer,integer,integer) to authenticated;

create or replace function private.ocade_usage_unlimited(p_user uuid)
returns table(why text,ends_at timestamptz) language sql stable security definer set search_path='' as $$
  select u.why,u.ends_at from (
    select 'owner'::text why,null::timestamptz ends_at from public.ocade_staff s
      where s.user_id=p_user and s.role in ('primary_owner','backup_owner')
    union all
    select 'grant'::text,g.ends_at from public.ocade_unlimited_grants g
      where g.user_id=p_user and g.revoked_at is null and(g.ends_at is null or g.ends_at>now())
    union all
    -- app_metadata is writable only through trusted administrative credentials.
    select 'grant'::text,null::timestamptz from auth.users a where a.id=p_user
      and a.raw_app_meta_data->>'production_verification'='true'
  )u order by u.why='owner' desc limit 1;
$$;

create function private.ocade_plan_usage_policy(p_tier text)
returns table(tier text,shared_session boolean,chat_limit bigint,work_limit bigint,week_limit bigint,offline_limit bigint)
language sql immutable set search_path='' as $$
  select case when p_tier in ('pro','max') then 'pro' else 'free' end,
    p_tier in ('pro','max'),
    case when p_tier in ('pro','max') then 88 else 28 end::bigint,
    case when p_tier in ('pro','max') then 88 else 8 end::bigint,
    case when p_tier in ('pro','max') then 828 else 228 end::bigint,
    case when p_tier in ('pro','max') then null else 100 end::bigint;
$$;

create function private.ocade_policy_for_user(p_user_id uuid)
returns table(tier text,shared_session boolean,chat_limit bigint,work_limit bigint,week_limit bigint,offline_limit bigint,unlimited boolean)
language plpgsql security definer set search_path='' as $$
declare v_tier text; v_staff public.ocade_staff_usage_limits%rowtype;
begin
  select g.tier into v_tier from public.ocade_active_entitlement_grant(p_user_id)g limit 1;
  select * into v_staff from public.ocade_staff_usage_limits where user_id=p_user_id;
  if found then
    return query select case when v_tier in('pro','max') then 'pro' else 'free' end,
      v_staff.shared_session_limit is not null,
      coalesce(v_staff.shared_session_limit,v_staff.chat_session_limit)::bigint,
      coalesce(v_staff.shared_session_limit,v_staff.work_session_limit)::bigint,
      v_staff.weekly_limit::bigint,v_staff.offline_session_limit::bigint,
      exists(select 1 from private.ocade_usage_unlimited(p_user_id));
  else
    return query select p.*,exists(select 1 from private.ocade_usage_unlimited(p_user_id))
      from private.ocade_plan_usage_policy(coalesce(v_tier,'free'))p;
  end if;
end;
$$;

create function private.ocade_check_online_quota(p_user_id uuid,p_surface text,p_session timestamptz,p_week timestamptz,p_cost bigint)
returns text language plpgsql security definer set search_path='' as $$
declare p record;v_session numeric;v_week numeric;v_limit bigint;
begin
  select * into p from private.ocade_policy_for_user(p_user_id);
  if p.unlimited then return null; end if;
  select coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end),0)
    into v_session from public.ocade_generation_permits r where r.user_id=p_user_id
    and r.session_window_start=p_session and (p.shared_session or r.surface=p_surface)
    and(r.status='succeeded' or(r.status='reserved' and r.expires_at>statement_timestamp()));
  v_limit:=case when p_surface='jarvis' then p.work_limit else p.chat_limit end;
  if v_session+p_cost>v_limit*100 then return 'session_exhausted';end if;
  select coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end),0)
    into v_week from public.ocade_generation_permits r where r.user_id=p_user_id
    and r.week_window_start=p_week and(r.status='succeeded' or(r.status='reserved' and r.expires_at>statement_timestamp()));
  if p.week_limit is not null and v_week+p_cost>p.week_limit*100 then return 'week_exhausted';end if;
  return null;
end;
$$;

create function private.ocade_check_offline_quota(p_user_id uuid,p_session timestamptz,p_cost bigint)
returns boolean language plpgsql security definer set search_path='' as $$
declare p record;v_used numeric;
begin
  select * into p from private.ocade_policy_for_user(p_user_id);
  if p.unlimited or p.offline_limit is null then return true;end if;
  select coalesce(sum(case when l.status in('pending_signature','active','preissued') and l.expires_at>statement_timestamp()
    then l.allocated_hundredths else l.consumed_hundredths end),0) into v_used
    from public.ocade_device_usage_leases l where l.user_id=p_user_id and l.session_window_start=p_session;
  return v_used+p_cost<=p.offline_limit*100;
end;
$$;

revoke all on function private.ocade_plan_usage_policy(text) from public,anon,authenticated;
revoke all on function private.ocade_policy_for_user(uuid) from public,anon,authenticated;
revoke all on function private.ocade_check_online_quota(uuid,text,timestamptz,timestamptz,bigint) from public,anon,authenticated;
revoke all on function private.ocade_check_offline_quota(uuid,timestamptz,bigint) from public,anon,authenticated;
grant execute on function private.ocade_plan_usage_policy(text),private.ocade_policy_for_user(uuid),
  private.ocade_check_online_quota(uuid,text,timestamptz,timestamptz,bigint),
  private.ocade_check_offline_quota(uuid,timestamptz,bigint) to service_role;

create index ocade_permits_session_policy on public.ocade_generation_permits(user_id,session_window_start,surface,status);
create index ocade_permits_week_policy on public.ocade_generation_permits(user_id,week_window_start,status);
