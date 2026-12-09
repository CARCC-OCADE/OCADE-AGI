-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260827173220
-- name: the_consent_table_was_built_twice
-- ---- BEGIN STATEMENTS ----
DROP POLICY IF EXISTS "Users record their own consent receipts" ON public.legal_consent_receipts;

DROP POLICY IF EXISTS "Users read their own consent receipts" ON public.legal_consent_receipts;
CREATE POLICY "Users read their own consent receipts"
  ON public.legal_consent_receipts
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP INDEX IF EXISTS public.idx_legal_consent_receipts_user;