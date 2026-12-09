-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260925132538
-- name: retire_trash_payments_and_side_threads
-- ---- BEGIN STATEMENTS ----
-- Retire schema the current product no longer has.
BEGIN;

DO $$
DECLARE
  _fn REGPROCEDURE;
BEGIN
  FOR _fn IN
    SELECT p.oid::regprocedure
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
         'ocade_purge_expired_conversation_trash',
         'ocade_conversation_trash_days',
         'apply_payment_webhook_event',
         'has_active_subscription',
         'enforce_controlled_rollout_evidence',
         'enforce_resume_attestation',
         'attachment_deletion_status',
         'ocade_admin_notification_delivery'
       )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', _fn);
  END LOOP;
END $$;

ALTER TABLE public.ocade_conversations DROP COLUMN IF EXISTS deleted_at;

DROP TABLE IF EXISTS public.ocade_invoices;
DROP TABLE IF EXISTS public.ocade_payment_events;
DROP TABLE IF EXISTS public.payment_webhook_events;
DROP TABLE IF EXISTS public.subscriptions;

CREATE OR REPLACE FUNCTION public.ocade_delete_messages_from(
  p_conversation_id UUID,
  p_from TIMESTAMPTZ
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  removed INTEGER;
BEGIN
  IF p_conversation_id IS NULL OR p_from IS NULL THEN
    RAISE EXCEPTION 'a conversation and a starting time are required'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  DELETE FROM public.ocade_messages
   WHERE conversation_id = p_conversation_id
     AND created_at >= p_from;

  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

ALTER TABLE public.ocade_messages DROP COLUMN IF EXISTS anchor_message_id;
ALTER TABLE public.ocade_messages DROP COLUMN IF EXISTS citations;
ALTER TABLE public.ocade_messages DROP COLUMN IF EXISTS reaction;
ALTER TABLE public.ocade_messages DROP COLUMN IF EXISTS token_usage;

COMMIT;