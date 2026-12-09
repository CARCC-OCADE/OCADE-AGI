-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111523
-- name: 20260720120249_bdd4f1d3-d4c4-4c34-b081-2d6c4097ba27
-- ---- BEGIN STATEMENTS ----

REVOKE EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_tenant_member(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_tenant_role(UUID, UUID, public.tenant_role) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_device_cap() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Ensure the functions can still run via triggers and policy expressions (they run
-- as the definer regardless of who invoked the query, so only EXECUTE grant matters
-- for direct RPC exposure).
GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_member(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.has_tenant_role(UUID, UUID, public.tenant_role) TO service_role;
