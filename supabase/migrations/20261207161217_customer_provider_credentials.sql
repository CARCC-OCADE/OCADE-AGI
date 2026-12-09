-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207161217
-- name: customer_provider_credentials
-- ---- BEGIN STATEMENTS ----
-- Customer credentials use the project's existing encrypted Vault. Public metadata
-- never contains a key, and only service-role RPCs may read or mutate credentials.
create table public.ocade_provider_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  secret_id uuid not null unique references vault.secrets(id),
  last_four text not null check (char_length(last_four) = 4),
  updated_at timestamptz not null default now()
);
alter table public.ocade_provider_credentials enable row level security;
revoke all on public.ocade_provider_credentials from public, anon, authenticated;
grant select (user_id, last_four, updated_at) on public.ocade_provider_credentials to authenticated;
grant all on public.ocade_provider_credentials to service_role;
create policy own_provider_metadata on public.ocade_provider_credentials for select to authenticated
  using (user_id = (select auth.uid()));

create function public.ocade_cleanup_provider_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return null;
end;
$$;
revoke all on function public.ocade_cleanup_provider_secret() from public, anon, authenticated;
create trigger cleanup_provider_secret after delete or update of secret_id
  on public.ocade_provider_credentials for each row
  execute function public.ocade_cleanup_provider_secret();

create function public.ocade_save_provider_key(p_user_id uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare new_secret_id uuid;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{20,256}$' then
    raise exception 'Invalid credential format';
  end if;
  new_secret_id := vault.create_secret(p_key, null, 'OCADE customer Gemini credential', null);
  insert into public.ocade_provider_credentials(user_id, secret_id, last_four)
    values(p_user_id, new_secret_id, right(p_key, 4))
    on conflict (user_id) do update set secret_id = excluded.secret_id,
      last_four = excluded.last_four, updated_at = now();
end;
$$;

create function public.ocade_read_provider_key(p_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from vault.decrypted_secrets s
    join public.ocade_provider_credentials c on c.secret_id = s.id
    where c.user_id = p_user_id;
$$;

create function public.ocade_provider_key_metadata(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('configured', true, 'lastFour', last_four,
    'updatedAt', updated_at) from public.ocade_provider_credentials where user_id = p_user_id),
    '{"configured":false}'::jsonb);
$$;

create function public.ocade_delete_provider_key(p_user_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.ocade_provider_credentials where user_id = p_user_id;
$$;

revoke all on function public.ocade_save_provider_key(uuid,text) from public, anon, authenticated;
revoke all on function public.ocade_read_provider_key(uuid) from public, anon, authenticated;
revoke all on function public.ocade_provider_key_metadata(uuid) from public, anon, authenticated;
revoke all on function public.ocade_delete_provider_key(uuid) from public, anon, authenticated;
grant execute on function public.ocade_save_provider_key(uuid,text) to service_role;
grant execute on function public.ocade_read_provider_key(uuid) to service_role;
grant execute on function public.ocade_provider_key_metadata(uuid) to service_role;
grant execute on function public.ocade_delete_provider_key(uuid) to service_role;
