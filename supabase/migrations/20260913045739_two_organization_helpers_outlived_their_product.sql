-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260913045739
-- name: two_organization_helpers_outlived_their_product
-- ---- BEGIN STATEMENTS ----
DROP FUNCTION IF EXISTS public.ocade_org_can_administer(p_organization_id uuid) CASCADE;
DROP FUNCTION IF EXISTS public.ocade_org_is_owner(p_organization_id uuid) CASCADE;