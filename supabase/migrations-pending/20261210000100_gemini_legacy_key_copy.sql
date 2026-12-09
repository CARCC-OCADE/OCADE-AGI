-- Copies each legacy Gemini key (public.ocade_provider_credentials) into the model registry as a
-- customer key. Without this, a user whose key exists only in the legacy table has no registry row,
-- and the companion serves them with managed keys instead of BYOK.
--
-- Pending draft. Not applied to any Supabase project. Runs after 20261210000000_model_registry.sql.
--
-- Provider: no seed defines the Gemini provider slug, so it is looked up, never named. The lookup
-- wants exactly one enabled google_gemini row with key_secret_name GEMINI_API_KEY (the prefix the
-- companion reads for Gemini). It runs only when legacy rows exist, so a database with none
-- migrates cleanly. Without a matching provider this raises and the migration stops.
--
-- Vault: the secret is re-created, never shared. The legacy secret_id is a foreign key to
-- vault.secrets, and its delete trigger removes that secret. A shared id would let a revoke or
-- re-save of either side delete the other side's secret. The key value stays inside the database:
-- it is read into a PL/pgSQL variable and handed to the save RPC, and no message names it.
--
-- Idempotent: a user with ANY registry row for this provider, live or revoked, is skipped. A
-- re-run therefore neither rotates a key nor brings back a key the user removed.
-- Concurrency: the save RPC upserts, so a registry save made during this migration would be
-- overwritten. The companion is not deployed yet, so the window is not expected to be hit.

do $copy$
declare
  v_provider_id uuid;
  v_provider_count integer;
  r record;
begin
  if not exists (select 1 from public.ocade_provider_credentials) then
    return;
  end if;

  select (array_agg(p.id))[1], count(*)
    into v_provider_id, v_provider_count
    from public.ai_providers as p
   where p.wire_format = 'google_gemini'
     and p.key_secret_name = 'GEMINI_API_KEY'
     and p.enabled;
  if v_provider_count <> 1 then
    raise exception 'Gemini provider lookup found % rows, expected exactly 1 (google_gemini, GEMINI_API_KEY, enabled)',
      v_provider_count using errcode = 'foreign_key_violation';
  end if;

  for r in
    select c.user_id, s.decrypted_secret
      from public.ocade_provider_credentials as c
      join vault.decrypted_secrets as s on s.id = c.secret_id
  loop
    if exists (
      select 1 from public.ai_provider_keys as k
       where k.provider_id = v_provider_id and k.owner = 'customer' and k.user_id = r.user_id
    ) then
      continue;
    end if;

    perform public.ocade_save_registry_provider_key(r.user_id, v_provider_id, r.decrypted_secret);
  end loop;
end;
$copy$;
