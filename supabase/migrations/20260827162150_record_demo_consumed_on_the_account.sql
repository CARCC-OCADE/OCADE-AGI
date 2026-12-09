-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260827162150
-- name: record_demo_consumed_on_the_account
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS demo_consumed_at timestamptz;

COMMENT ON COLUMN public.profiles.demo_consumed_at IS
  'When a demo session was consumed by the browser this account was created from. Null means none was recorded. Account-scoped: it says nothing about other devices or other accounts.';