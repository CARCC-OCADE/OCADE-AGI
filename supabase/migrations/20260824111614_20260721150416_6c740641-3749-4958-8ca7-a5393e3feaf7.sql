-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111614
-- name: 20260721150416_6c740641-3749-4958-8ca7-a5393e3feaf7
-- ---- BEGIN STATEMENTS ----
REVOKE EXECUTE ON FUNCTION public.find_conflicting_legal_id(text, text, text, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.find_similar_company_names(text, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.create_company_with_owner(jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.find_conflicting_legal_id(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.find_similar_company_names(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_company_with_owner(jsonb) TO service_role;