-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910010521
-- name: conversation_share_links
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_conversation_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  conversation_id uuid NOT NULL
    REFERENCES public.ocade_conversations(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  message_count integer NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  snapshot_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS ocade_conversation_shares_one_live_idx
  ON public.ocade_conversation_shares (conversation_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS ocade_conversation_shares_owner_idx
  ON public.ocade_conversation_shares (owner_id, created_at DESC);

ALTER TABLE public.ocade_conversation_shares ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_conversation_shares_owner_read
  ON public.ocade_conversation_shares;
CREATE POLICY ocade_conversation_shares_owner_read
  ON public.ocade_conversation_shares FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.ocade_conversation_shares FROM anon, authenticated;
GRANT SELECT ON TABLE public.ocade_conversation_shares TO authenticated;

CREATE OR REPLACE FUNCTION public.ocade_share_conversation(
  p_conversation_id uuid,
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
  conversation record;
  snapshot jsonb;
  total integer;
  result text;
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to share a conversation.'
      USING ERRCODE = 'PT403', DETAIL = 'authentication_required';
  END IF;

  IF p_expires_at IS NOT NULL AND p_expires_at <= now() THEN
    RAISE EXCEPTION 'A share cannot expire in the past.'
      USING ERRCODE = 'PT422', DETAIL = 'expiry_in_past';
  END IF;

  SELECT id, title, privacy_mode, user_id
    INTO conversation
    FROM public.ocade_conversations
   WHERE id = p_conversation_id;

  IF conversation.id IS NULL OR conversation.user_id <> actor THEN
    RAISE EXCEPTION 'That conversation is not available to share.'
      USING ERRCODE = 'PT403', DETAIL = 'not_found_or_forbidden';
  END IF;

  IF conversation.privacy_mode IS DISTINCT FROM 'private_sync' THEN
    RAISE EXCEPTION 'This conversation is stored only on your device, so there is nothing here to share. Switch its storage to Private Sync first.'
      USING ERRCODE = 'PT409', DETAIL = 'conversation_not_synchronised';
  END IF;

  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'role', m.role,
          'content', m.content,
          'created_at', m.created_at,
          'attachment_count', COALESCE(jsonb_array_length(m.attachments), 0)
        )
        ORDER BY m.created_at
      ),
      '[]'::jsonb
    ),
    COUNT(*)
  INTO snapshot, total
  FROM public.ocade_messages m
  WHERE m.conversation_id = p_conversation_id;

  IF total = 0 THEN
    RAISE EXCEPTION 'There is nothing in this conversation to share yet.'
      USING ERRCODE = 'PT409', DETAIL = 'conversation_empty';
  END IF;

  UPDATE public.ocade_conversation_shares
     SET title = conversation.title,
         messages = snapshot,
         message_count = total,
         snapshot_at = now(),
         expires_at = p_expires_at
   WHERE conversation_id = p_conversation_id
     AND revoked_at IS NULL
  RETURNING token INTO result;

  IF result IS NOT NULL THEN
    RETURN result;
  END IF;

  INSERT INTO public.ocade_conversation_shares
    (conversation_id, owner_id, title, messages, message_count, expires_at)
  VALUES
    (p_conversation_id, actor, conversation.title, snapshot, total, p_expires_at)
  RETURNING token INTO result;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_revoke_conversation_share(
  p_conversation_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
  revoked integer;
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to stop sharing a conversation.'
      USING ERRCODE = 'PT403', DETAIL = 'authentication_required';
  END IF;

  WITH stopped AS (
    UPDATE public.ocade_conversation_shares
       SET revoked_at = now()
     WHERE conversation_id = p_conversation_id
       AND owner_id = actor
       AND revoked_at IS NULL
    RETURNING 1
  )
  SELECT COUNT(*) INTO revoked FROM stopped;

  RETURN COALESCE(revoked, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_read_shared_conversation(p_token text)
RETURNS TABLE (
  title text,
  messages jsonb,
  message_count integer,
  snapshot_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.title, s.messages, s.message_count, s.snapshot_at
    FROM public.ocade_conversation_shares s
   WHERE s.token = p_token
     AND s.revoked_at IS NULL
     AND (s.expires_at IS NULL OR s.expires_at > now());
$$;

REVOKE ALL ON FUNCTION public.ocade_share_conversation(uuid, timestamptz)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ocade_revoke_conversation_share(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ocade_read_shared_conversation(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.ocade_share_conversation(uuid, timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_conversation_share(uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_read_shared_conversation(text)
  TO anon, authenticated;