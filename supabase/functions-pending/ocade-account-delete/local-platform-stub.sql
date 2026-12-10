-- Local-only stand-in for the Supabase platform pieces the production migrations assume: roles, the
-- auth schema, storage, vault, net and the extension search path. It is NOT Supabase and must never be
-- run against a project. It is not deployed: the edge function is bundled from its .ts imports only.
--
-- Use: a fresh, empty scratch database (CREATE DATABASE scratch first). Run this file once, then the
-- migrations in filename order (skipping .down.sql), then tests-local/account_delete_cascade.test.sql.
-- See that test's header for the commands.
--
-- Known limits: auth.users, sessions and mfa_factors carry only the columns the migrations touch.
-- auth.uid() and auth.jwt() read request.jwt.claims, as Supabase does.

-- Roles are cluster-wide, so create them only when a cluster does not have them yet.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then create role supabase_admin nologin; end if;
end $$;

create schema if not exists auth;
create schema if not exists extensions;
create schema if not exists storage;
create schema if not exists vault;
create schema if not exists realtime;
create schema if not exists net;
create schema if not exists private;

-- Supabase puts the extensions schema on the search path. Operator classes such as gin_trgm_ops
-- resolve through it, so the database default has to include it.
do $$
begin
  execute format('alter database %I set search_path = public, extensions', current_database());
end $$;
create extension if not exists pg_trgm with schema extensions;

create table auth.users (
  instance_id uuid,
  id uuid primary key default gen_random_uuid(),
  aud text,
  role text,
  email text,
  phone text,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  encrypted_password text,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz,
  is_anonymous boolean default false
);

create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz default now(),
  updated_at timestamptz,
  refreshed_at timestamp,
  not_after timestamptz,
  aal text,
  user_agent text,
  ip inet,
  factor_id uuid,
  tag text
);

create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  friendly_name text,
  factor_type text,
  status text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  secret text,
  phone text,
  last_challenged_at timestamptz
);

create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  provider text,
  identity_data jsonb,
  created_at timestamptz default now()
);

create table auth.refresh_tokens (
  id bigserial primary key,
  user_id text,
  token text,
  session_id uuid references auth.sessions (id) on delete cascade
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;

create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'anon')
$$;

create or replace function auth.email() returns text language sql stable as $$ select null::text $$;

grant usage on schema public, auth to anon, authenticated, service_role;

create table storage.buckets (
  id text primary key,
  name text,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  owner_id text,
  type text default 'STANDARD'
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  owner_id text,
  metadata jsonb,
  path_tokens text[],
  version text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  user_metadata jsonb
);

create or replace function storage.foldername(name text) returns text[] language sql as $$
  select string_to_array(name, '/')
$$;

create or replace function storage.filename(name text) returns text language sql as $$
  select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)]
$$;

create or replace function storage.extension(name text) returns text language sql as $$ select '' $$;

create or replace function net.http_post(
  url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000
) returns bigint language sql as $$ select 0::bigint $$;

create table vault.secrets (
  id uuid primary key default gen_random_uuid(),
  name text,
  description text not null default '',
  secret text not null,
  key_id uuid,
  nonce bytea,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create view vault.decrypted_secrets as
  select id, name, description, secret as decrypted_secret, created_at from vault.secrets;

create or replace function vault.create_secret(
  new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null
) returns uuid language sql as $$
  insert into vault.secrets (secret, name, description, key_id)
  values (new_secret, new_name, coalesce(new_description, ''), new_key_id)
  returning id
$$;

grant usage on schema vault to service_role;
grant select on vault.decrypted_secrets to service_role;

-- Supabase owns this event-trigger function; the migrations only reference it.
create or replace function public.rls_auto_enable() returns event_trigger language plpgsql as $$ begin end $$;
