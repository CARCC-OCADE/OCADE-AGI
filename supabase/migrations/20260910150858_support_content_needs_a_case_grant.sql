-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910150858
-- name: support_content_needs_a_case_grant
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_support_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL REFERENCES public.ocade_support_tickets(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 10),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT ocade_support_grants_window_check CHECK (expires_at > granted_at),
  CONSTRAINT ocade_support_grants_max_window_check
    CHECK (expires_at <= granted_at + INTERVAL '24 hours')
);

COMMENT ON TABLE public.ocade_support_grants IS
  'Time-bound, case-scoped, read-only access to one support ticket. Created only by ocade_open_support_case, which requires a recent second factor.';

CREATE INDEX IF NOT EXISTS ocade_support_grants_admin_idx
  ON public.ocade_support_grants (admin_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS ocade_support_grants_ticket_idx
  ON public.ocade_support_grants (ticket_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.ocade_support_access_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id UUID NOT NULL REFERENCES public.ocade_support_grants(id) ON DELETE CASCADE,
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL REFERENCES public.ocade_support_tickets(id) ON DELETE CASCADE,
  object_kind TEXT NOT NULL CHECK (object_kind IN ('ticket', 'message')),
  object_id UUID NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.ocade_support_access_events IS
  'One row per support object actually read under a grant. Append-only: nobody may update or delete these, including the admin who caused them.';

CREATE INDEX IF NOT EXISTS ocade_support_access_events_grant_idx
  ON public.ocade_support_access_events (grant_id, read_at DESC);
CREATE INDEX IF NOT EXISTS ocade_support_access_events_ticket_idx
  ON public.ocade_support_access_events (ticket_id, read_at DESC);

CREATE OR REPLACE FUNCTION public.ocade_support_grant_active(target_ticket UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ocade_support_grants g
    WHERE g.ticket_id = target_ticket
      AND g.admin_id = (SELECT auth.uid())
      AND g.revoked_at IS NULL
      AND g.expires_at > now()
  );
$$;
REVOKE ALL ON FUNCTION public.ocade_support_grant_active(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_support_grant_active(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ocade_open_support_case(
  target_ticket UUID,
  case_reason TEXT,
  minutes INTEGER DEFAULT 60
)
RETURNS public.ocade_support_grants LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  created public.ocade_support_grants;
BEGIN
  IF NOT private.ocade_is_support_admin() THEN
    RAISE EXCEPTION 'Only support admins may open a support case.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Opening a support case needs a recent second factor.' USING ERRCODE = '42501';
  END IF;

  IF minutes IS NULL OR minutes < 5 OR minutes > 1440 THEN
    RAISE EXCEPTION 'A support case may be opened for between 5 minutes and 24 hours.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ocade_support_grants (admin_id, ticket_id, reason, expires_at)
  VALUES ((SELECT auth.uid()), target_ticket, case_reason, now() + make_interval(mins => minutes))
  RETURNING * INTO created;

  RETURN created;
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_open_support_case(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_open_support_case(UUID, TEXT, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ocade_close_support_case(grant_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE public.ocade_support_grants
     SET revoked_at = now()
   WHERE id = grant_id
     AND admin_id = (SELECT auth.uid())
     AND revoked_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_close_support_case(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_close_support_case(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ocade_read_support_case(target_ticket UUID)
RETURNS TABLE (
  id UUID,
  ticket_id UUID,
  author_role TEXT,
  body TEXT,
  created_at TIMESTAMPTZ
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  live_grant UUID;
BEGIN
  SELECT g.id INTO live_grant
    FROM public.ocade_support_grants g
   WHERE g.ticket_id = target_ticket
     AND g.admin_id = (SELECT auth.uid())
     AND g.revoked_at IS NULL
     AND g.expires_at > now()
   ORDER BY g.expires_at DESC
   LIMIT 1;

  IF live_grant IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.ocade_support_access_events (grant_id, admin_id, ticket_id, object_kind, object_id)
  SELECT live_grant, (SELECT auth.uid()), target_ticket, 'message', m.id
    FROM public.ocade_support_messages m
   WHERE m.ticket_id = target_ticket;

  INSERT INTO public.ocade_support_access_events (grant_id, admin_id, ticket_id, object_kind, object_id)
  VALUES (live_grant, (SELECT auth.uid()), target_ticket, 'ticket', target_ticket);

  RETURN QUERY
    SELECT m.id, m.ticket_id, m.author_role, m.body, m.created_at
      FROM public.ocade_support_messages m
     WHERE m.ticket_id = target_ticket
     ORDER BY m.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_read_support_case(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_read_support_case(UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS "support_messages_ticket_read" ON public.ocade_support_messages;
CREATE POLICY "support_messages_ticket_read" ON public.ocade_support_messages
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.ocade_support_tickets ticket
      WHERE ticket.id = ticket_id AND ticket.user_id = (SELECT auth.uid())
    )
    OR public.ocade_support_grant_active(ticket_id)
  );

DROP POLICY IF EXISTS "support_messages_admin_create" ON public.ocade_support_messages;
CREATE POLICY "support_messages_admin_create" ON public.ocade_support_messages
  FOR INSERT TO authenticated WITH CHECK (
    author_id = (SELECT auth.uid()) AND author_role = 'support'
    AND private.ocade_is_support_admin()
    AND public.ocade_support_grant_active(ticket_id)
  );

ALTER TABLE public.ocade_support_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "support_grants_own_read" ON public.ocade_support_grants;
CREATE POLICY "support_grants_own_read" ON public.ocade_support_grants
  FOR SELECT TO authenticated USING (admin_id = (SELECT auth.uid()));

ALTER TABLE public.ocade_support_access_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "support_access_events_own_read" ON public.ocade_support_access_events;
CREATE POLICY "support_access_events_own_read" ON public.ocade_support_access_events
  FOR SELECT TO authenticated USING (admin_id = (SELECT auth.uid()));

REVOKE ALL ON public.ocade_support_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ocade_support_grants TO authenticated;
GRANT ALL ON public.ocade_support_grants TO service_role;

REVOKE ALL ON public.ocade_support_access_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ocade_support_access_events TO authenticated;
GRANT ALL ON public.ocade_support_access_events TO service_role;