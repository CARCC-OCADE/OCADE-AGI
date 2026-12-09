-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260929061031
-- name: scoped_jarvis_controls
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_service_controls
  DROP CONSTRAINT IF EXISTS ocade_service_controls_key_check;
ALTER TABLE public.ocade_service_controls
  ADD CONSTRAINT ocade_service_controls_key_check
  CHECK (key IN ('jarvis_execution', 'jarvis_agent', 'jarvis_extension'));
INSERT INTO public.ocade_service_controls (key)
VALUES ('jarvis_agent'), ('jarvis_extension')
ON CONFLICT (key) DO NOTHING;