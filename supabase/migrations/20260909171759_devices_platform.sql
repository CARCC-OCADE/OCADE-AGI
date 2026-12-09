-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909171759
-- name: devices_platform
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS platform TEXT
    CHECK (platform IS NULL OR platform IN ('windows', 'macos', 'android', 'ios'));

COMMENT ON COLUMN public.devices.platform IS
  'The operating system this device pairs from. Null on rows registered before it was recorded; never inferred.';

CREATE INDEX IF NOT EXISTS devices_user_created_idx
  ON public.devices (user_id, created_at DESC);