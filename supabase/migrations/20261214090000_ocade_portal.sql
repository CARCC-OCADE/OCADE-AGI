-- Export investor_leads separately before applying. Capture concurrent arrivals too.
lock table public.investor_leads in access exclusive mode;
create table private.investor_leads_before_portal as table public.investor_leads;
revoke all on private.investor_leads_before_portal from public, anon, authenticated;
alter table private.investor_leads_before_portal enable row level security;

alter table public.investor_leads
  add column name text, add column firm text, add column cheque_size text,
  add column message text, add column notes text,
  add column stage text not null default 'new'
    check (stage in ('new','contacted','meeting','committed','declined'));
-- Keep the existing email-only funnel working. Pipeline columns are internal.
revoke insert on public.investor_leads from anon, authenticated;
grant insert(email) on public.investor_leads to anon, authenticated;
grant select,insert,update on public.investor_leads to service_role;

create table public.admins (
  user_id uuid primary key references auth.users on delete restrict,
  role text not null check (role in ('owner','staff','readonly'))
);
insert into public.admins select user_id,'owner' from public.ocade_staff where role='primary_owner';
do $$ begin
  if (select count(*) from public.admins) <> 1 then raise exception 'Expected one primary owner'; end if;
end $$;
create table public.portal_invites (
  email text primary key, role text not null check(role in ('staff','readonly')),
  expires_at timestamptz not null default now()+interval '7 days'
);
create table public.portal_usage (
  user_id uuid primary key references auth.users on delete cascade,
  banned boolean not null default false,
  quota integer not null default 50 check(quota between 0 and 10000),
  used integer not null default 0, usage_day date not null default current_date,
  minute_start timestamptz, requests integer not null default 0
);
create table public.portal_mail (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  email text not null, message text not null, status text not null
    check(status in ('received','pending','sent','failed'))
);
create table public.portal_settings (
  id int primary key check(id=1), chat_enabled boolean not null default true,
  announcement text not null default ''
);
insert into public.portal_settings(id) values(1);
create table public.portal_audit (
  id bigint generated always as identity primary key, created_at timestamptz default now(),
  actor uuid not null, action text not null, target text not null
);
create table public.portal_intake (
  bucket text primary key, started timestamptz not null default now(), hits int not null default 1
);
do $$ declare t text; begin
  foreach t in array array['admins','portal_invites','portal_usage','portal_mail',
                          'portal_settings','portal_audit','portal_intake'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;
-- No browser writes. Google OAuth and the live role are checked again at the edge.
grant select on public.admins to authenticated;
create policy own_membership on public.admins for select to authenticated using (user_id=(select auth.uid()));
grant select on public.portal_audit to authenticated;
create policy owner_history on public.portal_audit for select to authenticated
  using (exists(select 1 from public.admins where user_id=(select auth.uid()) and role='owner'));
revoke update,delete,truncate on public.portal_audit from service_role;
create function private.reject_audit_edit() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Audit events are immutable'; end $$;
create trigger immutable before update or delete or truncate on public.portal_audit
  for each statement execute function private.reject_audit_edit();

create function public.portal_claim_invite(uid uuid) returns void language plpgsql set search_path='' as $$
declare invited text;
begin
  delete from public.portal_invites where email=(select lower(email) from auth.users
    where id=uid and email_confirmed_at is not null) and expires_at>now() returning role into invited;
  if found then
    insert into public.admins values(uid,invited) on conflict do nothing;
    insert into public.portal_audit(actor,action,target) values(uid,'accept',invited);
  end if;
end $$;
create function public.portal_rate(bucket_id text) returns boolean language plpgsql set search_path='' as $$
declare n integer;
begin
  delete from public.portal_intake where started < now()-interval '1 hour';
  insert into public.portal_intake(bucket) values(bucket_id)
    on conflict(bucket) do update set hits=portal_intake.hits+1 returning hits into n;
  return n<=5;
end $$;
create function public.portal_reserve(uid uuid, request_id text) returns uuid language plpgsql set search_path='' as $$
declare permit uuid;
begin
  if not (select chat_enabled from public.portal_settings where id=1) then return null; end if;
  insert into public.portal_usage(user_id) values(uid) on conflict do nothing;
  update public.portal_usage set
    used=case when usage_day=current_date then used+1 else 1 end, usage_day=current_date,
    requests=case when minute_start=date_trunc('minute',now()) then requests+1 else 1 end,
    minute_start=date_trunc('minute',now())
  where user_id=uid and not banned and quota>case when usage_day=current_date then used else 0 end
    and (minute_start is distinct from date_trunc('minute',now()) or requests<5);
  if not found then return null; end if;
  select permit_id into permit from public.ocade_acquire_generation_permit(
    uid,request_id,request_id,'chat','free',100,1000,1) where outcome='granted';
  if permit is null then raise exception 'No capacity' using errcode='P0001'; end if;
  return permit;
end $$;
revoke all on function public.portal_reserve(uuid,text), public.portal_claim_invite(uuid), public.portal_rate(text) from public,anon,authenticated;
grant execute on function public.portal_reserve(uuid,text), public.portal_claim_invite(uuid), public.portal_rate(text) to service_role;
