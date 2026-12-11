-- Lets a signed-in user call the account session RPCs from the browser (user JWT), with a caller check.
-- Pending; not applied to production.
--
-- Why: 20260902172411_account_session_authority.sql granted EXECUTE to service_role only, so the
-- Account page's "Signed-in sessions" panel got HTTP 403 and showed an error.
--
-- Supersedes the bodies in 20261210000500_session_rpc_auth.sql (same signatures). Differences:
--   - a user JWT may only act on its own rows: p_user_id must equal auth.uid(), otherwise the list is
--     empty and revoke removes 0 rows;
--   - a service_role call (no auth.uid()) is still allowed, so existing server callers keep working;
--   - any other caller (anon, no JWT) raises 42501.
-- EXECUTE is revoked from PUBLIC/anon and granted to authenticated and service_role.

CREATE OR REPLACE FUNCTION public.ocade_list_account_sessions(p_user_id UUID)
RETURNS TABLE (
  session_id uuid,
  created_at timestamptz,
  last_seen_at timestamptz,
  expires_at timestamptz,
  assurance text,
  user_agent text,
  ip_address text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public
AS $$
BEGIN
  IF auth.uid() IS NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'ocade_list_account_sessions: no authenticated user' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.created_at,
    COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at),
    s.not_after,
    s.aal::text,
    s.user_agent,
    host(s.ip)
  FROM auth.sessions s
  WHERE s.user_id = p_user_id
    AND (auth.uid() IS NULL OR s.user_id = auth.uid())
  ORDER BY COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at) DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_revoke_account_session(
  p_user_id UUID,
  p_session_id UUID
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public
AS $$
DECLARE
  v_removed integer;
BEGIN
  IF auth.uid() IS NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'ocade_revoke_account_session: no authenticated user' USING ERRCODE = '42501';
  END IF;

  DELETE FROM auth.sessions
    WHERE id = p_session_id
      AND user_id = p_user_id
      AND (auth.uid() IS NULL OR user_id = auth.uid());
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_revoke_other_account_sessions(
  p_user_id UUID,
  p_keep_session_id UUID DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public
AS $$
DECLARE
  v_removed integer;
BEGIN
  IF auth.uid() IS NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'ocade_revoke_other_account_sessions: no authenticated user' USING ERRCODE = '42501';
  END IF;

  DELETE FROM auth.sessions
    WHERE user_id = p_user_id
      AND (auth.uid() IS NULL OR user_id = auth.uid())
      AND (p_keep_session_id IS NULL OR id <> p_keep_session_id);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_list_account_sessions(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ocade_revoke_account_session(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ocade_revoke_other_account_sessions(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_list_account_sessions(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_account_session(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_other_account_sessions(uuid, uuid) TO authenticated, service_role;
