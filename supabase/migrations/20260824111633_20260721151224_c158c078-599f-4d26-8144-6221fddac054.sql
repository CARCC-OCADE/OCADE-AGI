-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111633
-- name: 20260721151224_c158c078-599f-4d26-8144-6221fddac054
-- ---- BEGIN STATEMENTS ----

REVOKE ALL ON FUNCTION public.is_tenant_owner_or_manager(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ficia_has_permission(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_tenant_owner_or_manager(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ficia_has_permission(uuid, uuid, text) TO authenticated, service_role;
