-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207162457
-- name: provider_key_format
-- ---- BEGIN STATEMENTS ----
create or replace function public.ocade_save_provider_key(p_user_id uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare new_secret_id uuid;
begin
  if p_key is null or char_length(p_key) not between 20 and 256 or p_key !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid credential format';
  end if;
  new_secret_id := vault.create_secret(p_key, null, 'OCADE customer Gemini credential', null);
  insert into public.ocade_provider_credentials(user_id, secret_id, last_four)
    values(p_user_id, new_secret_id, right(p_key, 4))
    on conflict (user_id) do update set secret_id = excluded.secret_id,
      last_four = excluded.last_four, updated_at = now();
end;
$$;


