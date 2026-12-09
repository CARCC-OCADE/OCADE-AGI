-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909140619
-- name: ocade_side_conversations
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_messages
  ADD COLUMN IF NOT EXISTS anchor_message_id UUID
  REFERENCES public.ocade_messages(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS ocade_messages_anchor_idx
  ON public.ocade_messages (anchor_message_id, created_at)
  WHERE anchor_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ocade_messages_conversation_thread_idx
  ON public.ocade_messages (conversation_id, created_at)
  WHERE anchor_message_id IS NULL;