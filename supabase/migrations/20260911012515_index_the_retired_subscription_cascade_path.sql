-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260911012515
-- name: index_the_retired_subscription_cascade_path
-- ---- BEGIN STATEMENTS ----
-- The cascade path and the own-history read use the same index.
CREATE INDEX IF NOT EXISTS ocade_retired_subscriptions_user_idx
  ON public.ocade_retired_subscriptions (user_id, expires_at DESC);