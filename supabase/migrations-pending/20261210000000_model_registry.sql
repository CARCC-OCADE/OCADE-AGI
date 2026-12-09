-- Managed model registry: providers, the models they serve, and per-provider keys.
--
-- Pending draft. Not applied to any Supabase project.
--
-- Access: RLS is enabled with no policies, and anon / authenticated / public are revoked.
-- Only the service role (Edge Functions) reads or writes these tables. Customers never
-- query them directly; the customer key view below is the only customer-facing read path,
-- and it omits the Vault secret id.
--
-- Secrets: no key value is stored here.
--   * Company keys are Edge Function secrets. ai_providers.key_secret_name is the env prefix,
--     and the function reads <prefix>_PRIMARY, <prefix>_SECONDARY, <prefix>_TERTIARY
--     (the same three-slot names ocade-intelligence v16 reads for GEMINI_API_KEY).
--   * Customer keys live in Vault. ai_provider_keys.vault_secret_id points at the Vault row.
--     The id is not a foreign key because the vault schema is not present in every database.
--
-- base_url is the API root. The companion function appends the path for each wire format:
--   openai_compatible   -> {base_url}/chat/completions   (base_url includes /v1 if the provider needs it)
--   google_gemini       -> {base_url}/v1beta/models/{model}:generateContent
--   anthropic_messages  -> {base_url}/v1/messages
--
-- Priority: higher value routes first, for both models and providers.

create table public.ai_providers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z][a-z0-9-]{1,39}$'),
  wire_format text not null
    check (wire_format in ('openai_compatible', 'google_gemini', 'anthropic_messages')),
  -- The last host label must start with a letter. That refuses IP literals in every form the
  -- fetcher's URL parser reads as IPv4 (169.254.169.254, 127.1, 2130706433, 0x7f000001, 0177.0.0.1)
  -- and bracketed IPv6 (no '[' is allowed). No real TLD starts with a digit.
  base_url text not null
    check (base_url ~ '^https://([a-z0-9-]+\.)*[a-z][a-z0-9-]*(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'),
  -- Env prefix only. Refuses any name starting with SUPABASE, so a row can never name the
  -- service-role key (bare SUPABASE included).
  key_secret_name text not null
    check (key_secret_name ~ '^[A-Z][A-Z0-9_]{2,60}$' and key_secret_name !~ '^SUPABASE'),
  enabled boolean not null default true,
  priority integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.ai_models (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.ai_providers (id) on delete restrict,
  model_id text not null check (char_length(model_id) between 1 and 200),
  capabilities jsonb not null default '{}'::jsonb
    check (jsonb_typeof(capabilities) = 'object'),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled', 'failed')),
  priority integer not null default 0,
  -- Per-window cap, in hundredths of a use. NULL means the registry sets no cap.
  usage_limit_hundredths bigint
    check (usage_limit_hundredths is null or usage_limit_hundredths >= 0),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (provider_id, model_id)
);

create index ai_models_provider_id_idx on public.ai_models (provider_id);
create index ai_models_routing_idx on public.ai_models (priority desc)
  where status = 'active' and enabled;

create table public.ai_provider_keys (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.ai_providers (id) on delete cascade,
  owner text not null check (owner in ('company', 'customer')),
  user_id uuid references auth.users (id) on delete cascade,
  key_last4 text not null check (key_last4 ~ '^[A-Za-z0-9_-]{4}$'),
  vault_secret_id uuid,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'invalid', 'revoked')),
  validated_at timestamptz,
  rotated_at timestamptz,
  created_at timestamptz not null default now(),
  -- A customer key is always owned by one user and always stored in Vault.
  check ((owner = 'customer') = (user_id is not null)),
  check (owner = 'company' or vault_secret_id is not null)
);

create index ai_provider_keys_provider_id_idx on public.ai_provider_keys (provider_id);
create index ai_provider_keys_user_id_idx on public.ai_provider_keys (user_id);
-- One live customer key per user per provider.
create unique index ai_provider_keys_one_customer_key
  on public.ai_provider_keys (provider_id, user_id)
  where owner = 'customer' and status <> 'revoked';

alter table public.ai_providers enable row level security;
alter table public.ai_models enable row level security;
alter table public.ai_provider_keys enable row level security;

revoke all on public.ai_providers, public.ai_models, public.ai_provider_keys
  from public, anon, authenticated;
grant select, insert, update, delete on public.ai_providers, public.ai_models, public.ai_provider_keys
  to service_role;

-- The only customer-facing read of key state. security_invoker keeps the base table's
-- grants and RLS in force, and the view contains no vault_secret_id.
create view public.ai_customer_provider_keys
  with (security_invoker = true) as
  select k.id, k.provider_id, k.user_id, k.key_last4, k.status,
         k.validated_at, k.rotated_at, k.created_at
    from public.ai_provider_keys k
   where k.owner = 'customer';

revoke all on public.ai_customer_provider_keys from public, anon, authenticated;
grant select on public.ai_customer_provider_keys to service_role;

comment on view public.ai_customer_provider_keys is
  'Customer key metadata only. Never exposes vault_secret_id or any key value.';

-- Deleting a key row (directly, or through the auth.users / ai_providers cascade) must also delete
-- the Vault secret it points at, or the customer key outlives its account. The Vault extension has
-- no delete function, so this is a plain delete, as in ocade_cleanup_provider_secret. plpgsql
-- resolves vault.secrets only when a row is deleted, so the migration still applies without vault.
create function public.ai_provider_keys_cleanup_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.vault_secret_id is not null then
    delete from vault.secrets where id = old.vault_secret_id;
  end if;
  return null;
end;
$$;

revoke all on function public.ai_provider_keys_cleanup_secret() from public, anon, authenticated;

create trigger ai_provider_keys_cleanup_secret
  after delete on public.ai_provider_keys
  for each row execute function public.ai_provider_keys_cleanup_secret();
