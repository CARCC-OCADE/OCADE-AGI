-- Reverses 20261210000000_model_registry.sql. Pending draft; not applied anywhere.
-- Drops the view first, then children before parents.

drop view if exists public.ai_customer_provider_keys;
drop trigger if exists ai_provider_keys_cleanup_secret on public.ai_provider_keys;
drop function if exists public.ai_provider_keys_cleanup_secret();
drop table if exists public.ai_provider_keys;
drop table if exists public.ai_models;
drop table if exists public.ai_providers;
