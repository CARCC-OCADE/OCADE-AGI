-- The parts of a Supabase project the migrations rely on, reduced to what they use.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login password 'x' noinherit; grant anon, authenticated, service_role to authenticator;
create schema auth; create schema extensions; create schema realtime;
create extension pgcrypto schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, created_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz, raw_app_meta_data jsonb default '{}');
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, created_at timestamptz default now(), updated_at timestamptz default now(), refreshed_at timestamp, user_agent text);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as
  $$ select pg_notify('realtime', jsonb_build_object('payload', payload, 'event', event, 'topic', topic)::text) $$;
create publication supabase_realtime;
create table public.admins (user_id uuid primary key references auth.users on delete cascade, role text);
create table public.portal_invites (email text);
grant usage on schema public, auth, extensions, realtime to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
