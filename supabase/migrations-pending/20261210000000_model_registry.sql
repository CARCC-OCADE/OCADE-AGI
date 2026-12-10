-- Managed model registry: providers, the models they serve, and per-provider keys.
--
-- Pending draft. Not applied to any Supabase project.
--
-- Access: RLS is enabled with no policies, and anon / authenticated / public are revoked.
-- Only the service role (Edge Functions) reads or writes these tables. Customers never
-- query them directly. No client read path exists yet; one must go through the service role and
-- expose only key_last4 and status (ai_customer_provider_keys is the view for that).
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
  base_url text not null
    check (base_url ~ '^https://[a-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'),
  -- Env prefix only. Refuses SUPABASE_* so a row can never name the service-role key.
  key_secret_name text not null
    check (key_secret_name ~ '^[A-Z][A-Z0-9_]{2,60}$' and key_secret_name !~ '^SUPABASE_'),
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
  -- Per-user cap per window, in hundredths of a use (one request is 100). A model must name
  -- a cap or be marked unlimited. Neither is a default: an insert without either is refused.
  usage_limit_hundredths bigint
    check (usage_limit_hundredths is null or usage_limit_hundredths >= 0),
  usage_unlimited boolean not null default false,
  -- Window length in seconds. Windows align to 2000-01-01 00:00 UTC, so the length must be whole
  -- seconds: date_bin refuses intervals that contain months.
  usage_window_seconds integer not null default 86400
    check (usage_window_seconds between 3600 and 2592000),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (provider_id, model_id),
  check (usage_limit_hundredths is not null or usage_unlimited),
  check (not (usage_unlimited and usage_limit_hundredths is not null))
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

-- The usage ledger: one row per user, model and window. Only the permit RPCs below write it.
create table public.ai_usage_windows (
  user_id uuid not null references auth.users (id) on delete cascade,
  model_id uuid not null references public.ai_models (id) on delete cascade,
  window_start timestamptz not null,
  used_hundredths bigint not null default 0 check (used_hundredths >= 0),
  primary key (user_id, model_id, window_start)
);

alter table public.ai_providers enable row level security;
alter table public.ai_models enable row level security;
alter table public.ai_provider_keys enable row level security;
alter table public.ai_usage_windows enable row level security;

revoke all on public.ai_providers, public.ai_models, public.ai_provider_keys, public.ai_usage_windows
  from public, anon, authenticated;
grant select, insert, update, delete on public.ai_providers, public.ai_models, public.ai_provider_keys, public.ai_usage_windows
  to service_role;

-- Key metadata for the service role only. security_invoker keeps the base table's grants and
-- RLS in force, and the view contains no vault_secret_id.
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

-- ---------------------------------------------------------------------------
-- Customer keys (BYOK). The key value enters Vault here and leaves Vault only through
-- ocade_read_registry_provider_key, which the companion calls server-side. Every function
-- is revoked from PUBLIC, anon and authenticated, then granted to service_role alone.
-- ---------------------------------------------------------------------------

-- Returns one row when the user has a customer key for the provider, and none otherwise.
-- api_key is set only for a live key (pending or active). An invalid key returns its status and
-- no secret, so the companion can refuse the request without falling back to a managed key.
-- A revoked key returns no row: the user removed it, so managed routing applies.
create function public.ocade_read_registry_provider_key(p_user_id uuid, p_provider_id uuid)
returns table (key_status text, api_key text)
language sql stable security definer set search_path = '' as $$
  select k.status,
         s.decrypted_secret
    from public.ai_provider_keys k
    left join vault.decrypted_secrets s
      on s.id = k.vault_secret_id and k.status in ('pending', 'active')
   where k.owner = 'customer'
     and k.user_id = p_user_id
     and k.provider_id = p_provider_id
     and k.status in ('pending', 'active', 'invalid');
$$;

create function public.ocade_save_registry_provider_key(p_user_id uuid, p_provider_id uuid, p_key text)
returns void
language plpgsql security definer set search_path = '' as $$
declare new_secret_id uuid;
begin
  -- char_length, not a {20,256} quantifier: PostgreSQL regex repetition is capped at 255.
  if p_key is null or char_length(p_key) not between 20 and 256 or p_key !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid credential format' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.ai_providers as p where p.id = p_provider_id and p.enabled) then
    raise exception 'Unknown provider' using errcode = 'foreign_key_violation';
  end if;

  new_secret_id := vault.create_secret(p_key, null, 'OCADE customer provider key', null);

  -- Re-saving replaces the live row. The trigger below deletes the Vault secret it no longer points at.
  insert into public.ai_provider_keys (provider_id, owner, user_id, key_last4, vault_secret_id, status)
  values (p_provider_id, 'customer', p_user_id, right(p_key, 4), new_secret_id, 'pending')
  on conflict (provider_id, user_id) where owner = 'customer' and status <> 'revoked'
  do update set vault_secret_id = excluded.vault_secret_id,
                key_last4 = excluded.key_last4,
                status = 'pending',
                validated_at = null,
                rotated_at = now();
end;
$$;

create function public.ocade_revoke_registry_provider_key(p_user_id uuid, p_provider_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare revoked_rows integer;
begin
  update public.ai_provider_keys
     set status = 'revoked'
   where owner = 'customer' and user_id = p_user_id and provider_id = p_provider_id
     and status <> 'revoked';
  get diagnostics revoked_rows = row_count;

  return revoked_rows > 0;
end;
$$;

-- Called when the provider refuses a live key. The key stays in Vault until it is re-saved or
-- revoked, and nothing returns it while the status is invalid.
create function public.ocade_mark_registry_provider_key_invalid(p_user_id uuid, p_provider_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare marked_rows integer;
begin
  update public.ai_provider_keys
     set status = 'invalid'
   where owner = 'customer' and user_id = p_user_id and provider_id = p_provider_id
     and status in ('pending', 'active');
  get diagnostics marked_rows = row_count;

  return marked_rows > 0;
end;
$$;

-- Vault secrets are deleted when their row is deleted, re-pointed, or revoked, so none are orphaned.
create function public.ocade_cleanup_registry_key_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from vault.secrets where id = old.vault_secret_id;
    return old;
  end if;

  if old.vault_secret_id is not null
     and (new.vault_secret_id is distinct from old.vault_secret_id
          or (new.status = 'revoked' and old.status <> 'revoked')) then
    delete from vault.secrets where id = old.vault_secret_id;
  end if;

  return new;
end;
$$;

create trigger ai_provider_keys_cleanup_secret
  after update of vault_secret_id, status or delete on public.ai_provider_keys
  for each row execute function public.ocade_cleanup_registry_key_secret();

revoke all on function public.ocade_read_registry_provider_key(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ocade_save_registry_provider_key(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.ocade_mark_registry_provider_key_invalid(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ocade_revoke_registry_provider_key(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ocade_cleanup_registry_key_secret() from public, anon, authenticated;

grant execute on function public.ocade_read_registry_provider_key(uuid, uuid) to service_role;
grant execute on function public.ocade_save_registry_provider_key(uuid, uuid, text) to service_role;
grant execute on function public.ocade_revoke_registry_provider_key(uuid, uuid) to service_role;
grant execute on function public.ocade_mark_registry_provider_key_invalid(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Usage permits. One RPC call reads the account's unlimited flag, checks the window and
-- charges it, in one statement for the charge, so two concurrent requests cannot both pass a
-- cap that only one fits under, and the companion makes no separate flag read it could act on
-- stale. The companion calls it before the first managed upstream attempt of a candidate,
-- refunds it if that candidate does not produce a 200, and keeps the charge when it does.
-- BYOK requests never call it. An account that public.ocade_account_unlimited lists (the
-- deployed function) is charged but never refused. If that function is missing or fails, the
-- grant raises and the companion answers 503 before any managed key is used.
-- A crash between the grant and the refund leaves that one use charged: the one known overcharge.
-- ---------------------------------------------------------------------------

create function public.ocade_registry_grant_permit(
  p_user_id uuid,
  p_model_id uuid,
  p_cost_hundredths bigint
)
-- Output names differ from the table's column names: the ON CONFLICT target uses window_start.
returns table (is_granted boolean, granted_window_start timestamptz)
language plpgsql security invoker set search_path = '' as $$
declare
  v_limit bigint;
  v_seconds integer;
  v_start timestamptz;
  v_used bigint;
begin
  if p_cost_hundredths is null or p_cost_hundredths <= 0 then
    raise exception 'invalid usage cost' using errcode = 'check_violation';
  end if;

  select m.usage_limit_hundredths, m.usage_window_seconds
    into v_limit, v_seconds
    from public.ai_models as m
   where m.id = p_model_id;
  if not found then
    raise exception 'unknown model' using errcode = 'foreign_key_violation';
  end if;

  v_start := date_bin(make_interval(secs => v_seconds), statement_timestamp(), timestamptz '2000-01-01 00:00:00+00');
  if exists (select 1 from public.ocade_account_unlimited(p_user_id)) then v_limit := null; end if;

  if v_limit is not null and p_cost_hundredths > v_limit then
    return query select false, v_start;
    return;
  end if;

  insert into public.ai_usage_windows as w (user_id, model_id, window_start, used_hundredths)
  values (p_user_id, p_model_id, v_start, p_cost_hundredths)
  on conflict (user_id, model_id, window_start) do update
     set used_hundredths = w.used_hundredths + excluded.used_hundredths
   where v_limit is null or w.used_hundredths + excluded.used_hundredths <= v_limit
  returning w.used_hundredths into v_used;

  return query select v_used is not null, v_start;
end;
$$;

create function public.ocade_registry_refund_permit(
  p_user_id uuid,
  p_model_id uuid,
  p_window_start timestamptz,
  p_cost_hundredths bigint
)
returns void
language sql security invoker set search_path = '' as $$
  update public.ai_usage_windows
     set used_hundredths = greatest(0, used_hundredths - p_cost_hundredths)
   where user_id = p_user_id
     and model_id = p_model_id
     and window_start = p_window_start;
$$;

revoke all on function public.ocade_registry_grant_permit(uuid, uuid, bigint) from public, anon, authenticated;
revoke all on function public.ocade_registry_refund_permit(uuid, uuid, timestamptz, bigint) from public, anon, authenticated;

grant execute on function public.ocade_registry_grant_permit(uuid, uuid, bigint) to service_role;
grant execute on function public.ocade_registry_refund_permit(uuid, uuid, timestamptz, bigint) to service_role;
