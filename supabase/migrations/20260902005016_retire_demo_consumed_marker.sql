-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260902005016
-- name: retire_demo_consumed_marker
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.profiles DROP COLUMN IF EXISTS demo_consumed_at;