-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909134243
-- name: ocade_message_client_key
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_messages ADD COLUMN IF NOT EXISTS client_key TEXT;

ALTER TABLE public.ocade_messages
  DROP CONSTRAINT IF EXISTS ocade_messages_client_key_length_check;
ALTER TABLE public.ocade_messages
  ADD CONSTRAINT ocade_messages_client_key_length_check
  CHECK (client_key IS NULL OR length(client_key) BETWEEN 8 AND 200);

CREATE UNIQUE INDEX IF NOT EXISTS ocade_messages_user_client_key_idx
  ON public.ocade_messages (user_id, client_key);