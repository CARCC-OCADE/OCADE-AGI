-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260923123921
-- name: close_client_write_paths
-- ---- BEGIN STATEMENTS ----
DROP POLICY IF EXISTS ocade_consolidated_insert ON public.user_roles;
DROP POLICY IF EXISTS ocade_consolidated_update ON public.user_roles;
DROP POLICY IF EXISTS ocade_consolidated_delete ON public.user_roles;
REVOKE INSERT, UPDATE, DELETE ON public.user_roles FROM anon, authenticated;

REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLES FROM anon, authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.ocade_entitlement_grants FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.ocade_commercial_usage FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.storage_tombstones FROM anon, authenticated;
REVOKE DELETE ON public.profiles FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS ocade_entitlement_grants_revoked_by_idx
  ON public.ocade_entitlement_grants (revoked_by);

ALTER TABLE public.ocade_generation_permits
  DROP CONSTRAINT IF EXISTS ocade_generation_permits_surface_check;
ALTER TABLE public.ocade_generation_permits
  ADD CONSTRAINT ocade_generation_permits_surface_check CHECK (surface = 'chat');

ALTER TABLE public.ocade_offline_usage_events
  DROP CONSTRAINT IF EXISTS ocade_offline_usage_events_surface_check;
ALTER TABLE public.ocade_offline_usage_events
  ADD CONSTRAINT ocade_offline_usage_events_surface_check CHECK (surface = 'chat');