-- Reverses 20261210000000_model_registry.sql. Pending draft; not applied anywhere.
-- Drops triggers and functions first, then the view, the ledger, then children before parents.

drop function if exists public.ocade_registry_refund_permit(uuid, uuid, timestamptz, bigint);
drop function if exists public.ocade_registry_grant_permit(uuid, uuid, boolean, bigint);

drop trigger if exists ai_provider_keys_cleanup_secret on public.ai_provider_keys;
drop function if exists public.ocade_cleanup_registry_key_secret();
drop function if exists public.ocade_mark_registry_provider_key_invalid(uuid, uuid);
drop function if exists public.ocade_revoke_registry_provider_key(uuid, uuid);
drop function if exists public.ocade_save_registry_provider_key(uuid, uuid, text);
drop function if exists public.ocade_read_registry_provider_key(uuid, uuid);

drop view if exists public.ai_customer_provider_keys;
drop table if exists public.ai_usage_windows;
drop table if exists public.ai_provider_keys;
drop table if exists public.ai_models;
drop table if exists public.ai_providers;
