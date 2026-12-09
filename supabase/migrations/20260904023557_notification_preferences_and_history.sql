-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260904023557
-- name: notification_preferences_and_history
-- ---- BEGIN STATEMENTS ----
-- Cross-device notification preferences and a delivery record, as PLAN.md §D
-- requires them. Mirrors
-- supabase/migrations/20260904090000_notification_preferences_and_history.sql.

CREATE TABLE IF NOT EXISTS public.ocade_notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  mute_optional boolean NOT NULL DEFAULT false,
  quiet_hours jsonb NOT NULL DEFAULT
    '{"enabled": false, "fromHour": 22, "toHour": 7, "timeZone": "UTC"}'::jsonb,
  categories jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  revision bigint NOT NULL DEFAULT 1,
  CONSTRAINT ocade_notification_preferences_documents CHECK (
    jsonb_typeof(quiet_hours) = 'object' AND jsonb_typeof(categories) = 'object'
  ),
  CONSTRAINT ocade_notification_preferences_revision CHECK (revision > 0)
);

ALTER TABLE public.ocade_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_notification_preferences_own_read ON public.ocade_notification_preferences;
CREATE POLICY ocade_notification_preferences_own_read
  ON public.ocade_notification_preferences FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS ocade_notification_preferences_own_write ON public.ocade_notification_preferences;
CREATE POLICY ocade_notification_preferences_own_write
  ON public.ocade_notification_preferences FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS ocade_notification_preferences_own_update ON public.ocade_notification_preferences;
CREATE POLICY ocade_notification_preferences_own_update
  ON public.ocade_notification_preferences FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE ON TABLE public.ocade_notification_preferences TO authenticated;
GRANT ALL ON TABLE public.ocade_notification_preferences TO service_role;

CREATE TABLE IF NOT EXISTS public.ocade_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  deep_link text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  delivery jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text NOT NULL,
  CONSTRAINT ocade_notifications_category CHECK (
    category IN (
      'approvals', 'task_outcomes', 'automation', 'security', 'account',
      'billing', 'support', 'organization', 'product_updates', 'status_incidents'
    )
  ),
  CONSTRAINT ocade_notifications_title CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT ocade_notifications_body CHECK (char_length(body) <= 2000),
  CONSTRAINT ocade_notifications_deep_link CHECK (
    deep_link IS NULL
    OR deep_link ~ '^/([A-Za-z0-9_\-.?&=%#][A-Za-z0-9_\-./?&=%#]*)?$'
  ),
  CONSTRAINT ocade_notifications_delivery CHECK (jsonb_typeof(delivery) = 'object'),
  CONSTRAINT ocade_notifications_idempotency UNIQUE (user_id, idempotency_key)
);

COMMENT ON TABLE public.ocade_notifications IS
  'Notification history with read and delivery state. Minimal payloads only: a title, a short body and a same-origin path. Never a prompt, an attachment, a secret, a payment credential or a local file path.';

CREATE INDEX IF NOT EXISTS ocade_notifications_account_recent_idx
  ON public.ocade_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ocade_notifications_account_unread_idx
  ON public.ocade_notifications (user_id)
  WHERE read_at IS NULL;

ALTER TABLE public.ocade_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_notifications_own_read ON public.ocade_notifications;
CREATE POLICY ocade_notifications_own_read
  ON public.ocade_notifications FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

GRANT SELECT ON TABLE public.ocade_notifications TO authenticated;
GRANT ALL ON TABLE public.ocade_notifications TO service_role;

CREATE OR REPLACE FUNCTION public.ocade_mark_notification_read(p_notification_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected integer;
BEGIN
  UPDATE public.ocade_notifications
     SET read_at = now()
   WHERE id = p_notification_id
     AND user_id = auth.uid()
     AND read_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected integer;
BEGIN
  UPDATE public.ocade_notifications
     SET read_at = now()
   WHERE user_id = auth.uid()
     AND read_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_mark_notification_read(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_mark_all_notifications_read() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ocade_mark_notification_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_mark_all_notifications_read() TO authenticated;

CREATE OR REPLACE FUNCTION public.ocade_record_notification(
  p_user_id uuid,
  p_category text,
  p_title text,
  p_body text,
  p_deep_link text,
  p_idempotency_key text,
  p_delivery jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inserted uuid;
BEGIN
  INSERT INTO public.ocade_notifications
    (user_id, category, title, body, deep_link, idempotency_key, delivery)
  VALUES
    (p_user_id, p_category, p_title, COALESCE(p_body, ''), p_deep_link, p_idempotency_key,
     COALESCE(p_delivery, '{}'::jsonb))
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING id INTO inserted;

  IF inserted IS NULL THEN
    SELECT id INTO inserted
      FROM public.ocade_notifications
     WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key;
  END IF;

  RETURN inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_record_notification(uuid, text, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_record_notification(uuid, text, text, text, text, text, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.ocade_save_notification_preferences(
  p_mute_optional boolean,
  p_quiet_hours jsonb,
  p_categories jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_revision bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A notification preference belongs to an account.';
  END IF;

  INSERT INTO public.ocade_notification_preferences
    (user_id, mute_optional, quiet_hours, categories, updated_at, revision)
  VALUES
    (auth.uid(), p_mute_optional, p_quiet_hours, p_categories, now(), 1)
  ON CONFLICT (user_id) DO UPDATE
    SET mute_optional = EXCLUDED.mute_optional,
        quiet_hours = EXCLUDED.quiet_hours,
        categories = EXCLUDED.categories,
        updated_at = now(),
        revision = public.ocade_notification_preferences.revision + 1
  RETURNING revision INTO next_revision;

  RETURN next_revision;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_save_notification_preferences(boolean, jsonb, jsonb)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ocade_save_notification_preferences(boolean, jsonb, jsonb)
  TO authenticated;