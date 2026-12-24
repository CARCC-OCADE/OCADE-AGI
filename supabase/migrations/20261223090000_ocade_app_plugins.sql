-- Plugins: a connector can now sign in with OAuth, carry instructions and ask before it changes anything.
-- `auth` holds the sealed (AES-GCM, see providers.ts) sign-in: service, client and tokens. Like `token`, it is
-- readable only by the service role.
alter table public.ocade_app_connectors
  add column if not exists auth text check (auth is null or char_length(auth) <= 60000),
  add column if not exists method text not null default 'token' check (method in ('none', 'token', 'oauth')),
  add column if not exists status text not null default 'ready' check (status in ('ready', 'reconnect')),
  add column if not exists approval text not null default 'ask' check (approval in ('ask', 'auto')),
  add column if not exists instructions text check (instructions is null or char_length(instructions) <= 4000);
update public.ocade_app_connectors set method = 'none' where token is null and auth is null and method = 'token';
grant select (method, status, approval, instructions) on public.ocade_app_connectors to authenticated;
grant update (approval) on public.ocade_app_connectors to authenticated;

-- OCADE's registration with each sign-in service, shared by everyone who connects to it.
create table if not exists public.ocade_app_oauth_clients (
  issuer text primary key check (char_length(issuer) <= 500),
  client text not null,
  created_at timestamptz not null default now()
);
-- A sign-in that has been started and not finished. One use, ten minutes, bound to the person who started it.
create table if not exists public.ocade_app_oauth_flows (
  state_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  flow text not null,
  expires_at timestamptz not null
);
create index if not exists ocade_app_oauth_flows_expiry on public.ocade_app_oauth_flows (expires_at);
alter table public.ocade_app_oauth_clients enable row level security;
alter table public.ocade_app_oauth_flows enable row level security;
revoke all on public.ocade_app_oauth_clients, public.ocade_app_oauth_flows from public, anon, authenticated;
grant all on public.ocade_app_oauth_clients, public.ocade_app_oauth_flows to service_role;
