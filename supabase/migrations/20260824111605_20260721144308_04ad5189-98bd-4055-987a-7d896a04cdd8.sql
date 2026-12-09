-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111605
-- name: 20260721144308_04ad5189-98bd-4055-987a-7d896a04cdd8
-- ---- BEGIN STATEMENTS ----

REVOKE EXECUTE ON FUNCTION public.enforce_resume_attestation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_resume_version_number() FROM PUBLIC, anon, authenticated;
