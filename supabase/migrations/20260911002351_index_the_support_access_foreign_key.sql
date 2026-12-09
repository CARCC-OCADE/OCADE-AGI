-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260911002351
-- name: index_the_support_access_foreign_key
-- ---- BEGIN STATEMENTS ----
CREATE INDEX IF NOT EXISTS ocade_support_access_events_admin_idx
  ON public.ocade_support_access_events (admin_id, read_at DESC);