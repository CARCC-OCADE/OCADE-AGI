-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909165656
-- name: ocade_message_citations_and_reactions
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_messages
  ADD COLUMN IF NOT EXISTS citations JSONB,
  ADD COLUMN IF NOT EXISTS reaction TEXT
    CHECK (reaction IS NULL OR reaction IN ('helpful', 'not_helpful'));

COMMENT ON COLUMN public.ocade_messages.citations IS
  'Evidence for an assistant answer: up to ten citations, each naming its source and locator. Read whole; never filtered on.';
COMMENT ON COLUMN public.ocade_messages.reaction IS
  'The reader''s own feedback on this answer: helpful, not_helpful, or nothing.';