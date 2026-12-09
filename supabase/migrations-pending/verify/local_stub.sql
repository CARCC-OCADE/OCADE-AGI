-- Local-only stand-in for Supabase (auth.users, vault, roles). Not Supabase; never run against a project.
-- Local stand-in for the Supabase pieces the pending migration touches. Not Supabase.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now());
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text, description text not null default '', secret text not null, key_id uuid, nonce bytea, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create view vault.decrypted_secrets as select id, name, description, secret as decrypted_secret, created_at from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null)
returns uuid language sql as $$ insert into vault.secrets (secret, name, description, key_id) values (new_secret, new_name, coalesce(new_description,''), new_key_id) returning id $$;
grant usage on schema vault to service_role;
grant select on vault.decrypted_secrets to service_role;
grant select, delete on vault.secrets to postgres;
-- Supabase gives the owner of vault.secrets to postgres; the function bodies run as definer.
-- Migration files run as the stub superuser here.
