-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111743
-- name: 20260816091131_cf164c67-50c9-4dff-96ac-9035b8f7bdb8
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS appearance_depth_3d boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS appearance_depth_strength smallint NOT NULL DEFAULT 100;

ALTER TABLE public.user_settings
  DROP CONSTRAINT IF EXISTS user_settings_depth_strength_range;

ALTER TABLE public.user_settings
  ADD CONSTRAINT user_settings_depth_strength_range
  CHECK (appearance_depth_strength BETWEEN 0 AND 200);