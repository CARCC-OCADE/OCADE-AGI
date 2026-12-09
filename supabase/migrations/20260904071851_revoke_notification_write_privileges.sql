-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260904071851
-- name: revoke_notification_write_privileges
-- ---- BEGIN STATEMENTS ----
REVOKE ALL ON TABLE public.ocade_notifications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ocade_notification_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ocade_notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ocade_notification_preferences TO authenticated;