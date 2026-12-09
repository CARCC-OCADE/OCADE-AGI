-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910074432
-- name: conversation_trash_and_restore
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_conversations
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

COMMENT ON COLUMN public.ocade_conversations.deleted_at IS
  'When this conversation was moved to trash. NULL means it is not in the trash. Purged after the undo period; see ocade_conversation_trash_days().';

CREATE INDEX IF NOT EXISTS ocade_conversations_trash_idx
  ON public.ocade_conversations (user_id, deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.ocade_conversation_trash_days()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT 30 $$;

CREATE OR REPLACE FUNCTION public.ocade_purge_expired_conversation_trash()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
  removed integer;
BEGIN
  IF actor IS NULL THEN RETURN 0; END IF;

  WITH gone AS (
    DELETE FROM public.ocade_conversations
     WHERE user_id = actor
       AND deleted_at IS NOT NULL
       AND deleted_at < now() - make_interval(days => public.ocade_conversation_trash_days())
    RETURNING 1
  )
  SELECT COUNT(*) INTO removed FROM gone;

  RETURN COALESCE(removed, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_conversation_trash_days() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ocade_purge_expired_conversation_trash() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_conversation_trash_days() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_purge_expired_conversation_trash() TO authenticated;