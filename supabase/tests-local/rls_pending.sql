-- Local-only RLS checks for the Supabase migration chain and the pending migrations.
--
-- Run by supabase/tests-local/rls_pending.sh, never against a Supabase project.
-- Two phases, selected with psql variables:
--   run_stub=1   create the Supabase surface the chain depends on (roles, auth,
--                storage, vault, extensions, realtime publication, public default
--                grants) on a fresh cluster. Minimal shapes: only what the
--                migrations reference.
--   run_assert=1 assert RLS and grant state after baseline and pending are applied.

\if :run_stub
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

-- auth: the GoTrue tables and helpers the chain reads or references.
create schema if not exists auth;
create table auth.users (
  id uuid primary key,
  email text,
  phone text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  aal text,
  not_after timestamptz,
  refreshed_at timestamp,
  user_agent text,
  ip inet,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table auth.refresh_tokens (
  id bigserial primary key,
  token text,
  user_id text,
  revoked boolean not null default false,
  session_id uuid references auth.sessions (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  friendly_name text,
  factor_type text not null,
  status text not null default 'unverified',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table auth.mfa_amr_claims (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references auth.sessions (id) on delete cascade,
  authentication_method text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Supabase exposes the request JWT as a GUC; these mirror its helpers.
create or replace function auth.jwt() returns jsonb
  language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid() returns uuid
  language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

create or replace function auth.role() returns text
  language sql stable as $$
  select auth.jwt() ->> 'role'
$$;

-- storage: buckets and objects with RLS on, as in Supabase.
create schema if not exists storage;
create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;

create or replace function storage.foldername(name text) returns text[]
  language sql immutable as $$
  select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
$$;

-- vault: secrets are reachable only from the owner role, as in Supabase.
create schema if not exists vault;
create table vault.secrets (
  id uuid primary key default gen_random_uuid(),
  name text unique,
  description text not null default '',
  secret text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create view vault.decrypted_secrets as
  select id, name, description, secret as decrypted_secret, created_at, updated_at
    from vault.secrets;
create or replace function vault.create_secret(
  new_secret text, new_name text default null, new_description text default ''
) returns uuid
  language plpgsql as $$
declare
  v_id uuid;
begin
  insert into vault.secrets (secret, name, description)
    values (new_secret, new_name, new_description)
    returning id into v_id;
  return v_id;
end $$;
revoke all on schema vault from public, anon, authenticated;
revoke all on all tables in schema vault from public, anon, authenticated;

-- extensions: the schema only. The chain creates pg_trgm and later moves it here
-- (20260824112355), as it does on Supabase.
create schema if not exists extensions;

-- Realtime publication, created empty; the chain adds tables to it.
create publication supabase_realtime;

-- Platform object that production has but no migration creates. Stubbed as a
-- no-op: it does not enable RLS, so the RLS checks below rely only on the migrations.
create or replace function public.rls_auto_enable() returns event_trigger
  language plpgsql as $$ begin end $$;

grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
\endif

\if :run_assert
create schema if not exists rls_test;
grant usage on schema rls_test to public;

create table rls_test.targets (
  id serial primary key,
  grp text not null,
  tbl text not null
);

insert into rls_test.targets (grp, tbl) values
  ('named', 'ocade_device_pairings'),
  ('named', 'ocade_device_tokens'),
  ('named', 'ocade_device_tasks'),
  ('named', 'ocade_generation_permits'),
  ('pending-created', 'ai_providers'),
  ('pending-created', 'ai_models'),
  ('pending-created', 'ai_provider_keys');

create table rls_test.results (
  id serial primary key,
  grp text not null,
  tbl text not null,
  check_name text not null,
  ok boolean not null,
  detail text not null
);

-- Runs a statement and returns 'OK' or the SQLSTATE it raised. Catches everything,
-- so one failing probe cannot abort the run.
create or replace function rls_test.probe(q text) returns text
  language plpgsql as $$
begin
  execute q;
  return 'OK';
exception when others then
  return sqlstate;
end $$;
grant execute on function rls_test.probe(text) to public;

do $$
declare
  r record;
  rl text;
  tbl_exists boolean;
  rls_on boolean;
  bad_policies integer;
  priv_sel boolean;
  priv_ins boolean;
  probe_sel text;
  probe_ins text;
  qname text;
begin
  for r in select grp, tbl from rls_test.targets order by id loop
    qname := format('public.%I', r.tbl);
    select exists (
      select 1 from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = r.tbl and c.relkind in ('r', 'p')
    ) into tbl_exists;

    if not tbl_exists then
      insert into rls_test.results (grp, tbl, check_name, ok, detail) values
        (r.grp, r.tbl, 'table exists', false, 'missing after migrations applied'),
        (r.grp, r.tbl, 'RLS enabled', false, 'table missing'),
        (r.grp, r.tbl, 'no policy grants anon/authenticated/public', false, 'table missing'),
        (r.grp, r.tbl, 'anon cannot SELECT', false, 'table missing'),
        (r.grp, r.tbl, 'anon cannot INSERT', false, 'table missing'),
        (r.grp, r.tbl, 'authenticated cannot SELECT', false, 'table missing'),
        (r.grp, r.tbl, 'authenticated cannot INSERT', false, 'table missing');
      continue;
    end if;

    insert into rls_test.results (grp, tbl, check_name, ok, detail)
      values (r.grp, r.tbl, 'table exists', true, 'present');

    select c.relrowsecurity into rls_on from pg_class c where c.oid = qname::regclass;
    insert into rls_test.results (grp, tbl, check_name, ok, detail)
      values (r.grp, r.tbl, 'RLS enabled', rls_on, 'relrowsecurity=' || rls_on);

    select count(*) into bad_policies from pg_policies
     where schemaname = 'public' and tablename = r.tbl
       and roles::text[] && array['anon', 'authenticated', 'public'];
    insert into rls_test.results (grp, tbl, check_name, ok, detail)
      values (r.grp, r.tbl, 'no policy grants anon/authenticated/public',
              bad_policies = 0, bad_policies || ' such policies');

    foreach rl in array array['anon', 'authenticated'] loop
      priv_sel := has_table_privilege(rl, qname, 'SELECT');
      priv_ins := has_table_privilege(rl, qname, 'INSERT');

      execute format('set role %I', rl);
      probe_sel := rls_test.probe(format('select 1 from public.%I', r.tbl));
      probe_ins := rls_test.probe(format('insert into public.%I default values', r.tbl));
      execute 'reset role';

      -- Only 42501 (insufficient_privilege) counts as denied. Any other error, such as
      -- 23502 (not-null violation), means the write reached the table, so it fails.
      insert into rls_test.results (grp, tbl, check_name, ok, detail) values
        (r.grp, r.tbl, rl || ' cannot SELECT',
         not priv_sel and probe_sel = '42501',
         'has_table_privilege=' || priv_sel || ' probe=' || probe_sel),
        (r.grp, r.tbl, rl || ' cannot INSERT',
         not priv_ins and probe_ins = '42501',
         'has_table_privilege=' || priv_ins || ' probe=' || probe_ins);
    end loop;
  end loop;
end $$;

\echo
select id, grp, tbl, check_name,
       case when ok then 'PASS' else 'FAIL' end as result, detail
  from rls_test.results order by id;

select grp, count(*) filter (where ok) as passed, count(*) as total
  from rls_test.results group by grp order by grp;

select count(*) filter (where ok) as passed,
       count(*) as total,
       count(*) filter (where not ok) as failed
  from rls_test.results;

do $$
begin
  if exists (select 1 from rls_test.results where not ok) then
    raise exception 'RLS checks failed: % of % checks',
      (select count(*) from rls_test.results where not ok),
      (select count(*) from rls_test.results);
  end if;
end $$;
\endif
