-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111541
-- name: 20260721135930_79977e44-6466-46ea-af1e-3e10bb1cc131
-- ---- BEGIN STATEMENTS ----
CREATE POLICY "Users can clear own old activity"
  ON public.activity_log
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() AND created_at < (now() - interval '30 days'));