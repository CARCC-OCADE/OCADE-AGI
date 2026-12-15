-- Disposable PostgreSQL only. Provide the existing production API contract.
begin;
create schema auth;
create schema private;
create role anon;
create role authenticated;
create role service_role bypassrls;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
insert into auth.users values ('11111111-1111-4111-8111-111111111111','owner@example.invalid',now());
create table public.ocade_staff as select id user_id,'primary_owner'::text role from auth.users;
create table public.investor_leads(id uuid primary key default gen_random_uuid(),email text not null, created_at timestamptz default now());
alter table public.investor_leads enable row level security;
insert into public.investor_leads(email) values('lead@example.invalid');
create function public.ocade_acquire_generation_permit(uuid,text,text,text,text,bigint,bigint,bigint)
  returns table(permit_id uuid,outcome text) language sql as $$select gen_random_uuid(),'granted'::text$$;
\ir ../supabase/migrations/20261214090000_ocade_portal.sql
do $$
declare uid uuid:='11111111-1111-4111-8111-111111111111';
begin
  if (select count(*) from private.investor_leads_before_portal)<>1
    or (select count(*) from public.admins where role='owner')<>1 then raise exception 'bootstrap failed'; end if;
  if has_table_privilege('authenticated','public.admins','insert')
    or has_column_privilege('anon','public.investor_leads','notes','insert')
    or has_function_privilege('anon','public.portal_reserve(uuid,text)','execute')
    or has_table_privilege('service_role','public.portal_audit','update') then raise exception 'unexpected grant'; end if;
  for i in 1..5 loop
    if public.portal_reserve(uid,i::text) is null then raise exception 'early refusal'; end if;
  end loop;
  if public.portal_reserve(uid,'6') is not null then raise exception 'rate limit failed'; end if;
  update public.portal_usage set minute_start=null,quota=5;
  if public.portal_reserve(uid,'7') is not null then raise exception 'daily quota failed'; end if;
  update public.portal_usage set quota=50,banned=true;
  if public.portal_reserve(uid,'8') is not null then raise exception 'ban failed'; end if;
  insert into public.portal_audit(actor,action,target) values(uid,'test','fixture');
  begin
    delete from public.portal_audit;
    raise exception 'audit deletion succeeded' using errcode='23514';
  exception when raise_exception then null;
  end;
end $$;
rollback;
