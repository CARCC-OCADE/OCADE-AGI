-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111532
-- name: 20260721134445_4eb84b03-6a68-40d0-9807-4579160d5272
-- ---- BEGIN STATEMENTS ----
-- Lock down direct compliance log inserts. Clients must go through the
-- server function which uses supabaseAdmin after validating the caller.
DROP POLICY IF EXISTS audit_log_self_insert ON public.compliance_audit_log;
REVOKE INSERT, UPDATE, DELETE ON public.compliance_audit_log FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.compliance_audit_log FROM anon;