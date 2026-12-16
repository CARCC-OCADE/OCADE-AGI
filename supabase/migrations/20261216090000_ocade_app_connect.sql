-- One-click Connect: pairing without a typed code.
--
-- A link row is created from one side and completed from the other:
--   * Companion first: link-start stores the device's future token hash and returns a claim the
--     Companion opens in the browser; the signed-in web app approves it (link-approve).
--   * Browser first: link-offer stores the user and returns a claim the web app hands to an
--     installed Companion through the ocade:// link; the Companion redeems it (link-redeem).
-- Only hashes are stored. Rows expire after ten minutes and are deleted when used.

create table if not exists public.ocade_app_links (
  claim_hash text primary key,
  user_id uuid references auth.users (id) on delete cascade,
  token_hash text unique,
  name text check (name is null or char_length(name) between 1 and 80),
  platform text check (platform is null or char_length(platform) between 1 and 40),
  ip_hash text,
  expires_at timestamptz not null default now() + interval '10 minutes',
  check ((user_id is null) <> (token_hash is null))
);
alter table public.ocade_app_links enable row level security;
revoke all on public.ocade_app_links from public, anon, authenticated;

-- Account memory kept on the server, so it follows the account across browsers and devices.
create table if not exists public.ocade_app_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  text text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists ocade_app_memory_user on public.ocade_app_memory (user_id, created_at);
alter table public.ocade_app_memory enable row level security;
revoke all on public.ocade_app_memory from public, anon;
grant select, insert, update (text), delete on public.ocade_app_memory to authenticated;
drop policy if exists "own memory read" on public.ocade_app_memory;
create policy "own memory read" on public.ocade_app_memory for select using (user_id = auth.uid());
drop policy if exists "own memory add" on public.ocade_app_memory;
create policy "own memory add" on public.ocade_app_memory for insert with check (user_id = auth.uid());
drop policy if exists "own memory edit" on public.ocade_app_memory;
create policy "own memory edit" on public.ocade_app_memory for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own memory delete" on public.ocade_app_memory;
create policy "own memory delete" on public.ocade_app_memory for delete using (user_id = auth.uid());

-- Remote MCP servers the user connected (GitHub, Canva, any streamable-HTTP server).
-- The access token is readable only by the service role; the browser sees whether one is set.
create table if not exists public.ocade_app_connectors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  token text check (token is null or char_length(token) <= 4000),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, url)
);
alter table public.ocade_app_connectors enable row level security;
revoke all on public.ocade_app_connectors from public, anon, authenticated;
grant select (id, user_id, name, url, enabled, created_at) on public.ocade_app_connectors to authenticated;
grant update (enabled) on public.ocade_app_connectors to authenticated;
grant delete on public.ocade_app_connectors to authenticated;
drop policy if exists "own connectors read" on public.ocade_app_connectors;
create policy "own connectors read" on public.ocade_app_connectors for select using (user_id = auth.uid());
drop policy if exists "own connectors toggle" on public.ocade_app_connectors;
create policy "own connectors toggle" on public.ocade_app_connectors for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own connectors delete" on public.ocade_app_connectors;
create policy "own connectors delete" on public.ocade_app_connectors for delete using (user_id = auth.uid());

-- Team mode: a leader splits the task between several agents on the device (apps/companion/ocade_companion/team.py).
alter table public.ocade_app_tasks add column if not exists team boolean not null default false;
