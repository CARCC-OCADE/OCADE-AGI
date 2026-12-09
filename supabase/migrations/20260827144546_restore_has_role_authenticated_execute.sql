-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260827144546
-- name: restore_has_role_authenticated_execute
-- ---- BEGIN STATEMENTS ----
BEGIN;

DO $$
BEGIN
  IF pg_catalog.to_regprocedure('public.has_role(uuid,public.app_role)') IS NULL THEN
    RAISE EXCEPTION 'Expected RLS helper public.has_role(uuid, public.app_role) is missing';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.has_role(UUID, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO authenticated, service_role;

COMMIT;