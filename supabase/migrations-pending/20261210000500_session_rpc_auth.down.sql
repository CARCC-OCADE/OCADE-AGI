-- Reverses 20261210000500_session_rpc_auth.sql: restores the definitions that had no auth.uid() check.
-- Pending draft; not applied anywhere. Grants were never changed by the up migration, so none are restored here.

-- list and revoke_account_session: verbatim from 20260902172411_account_session_authority.sql.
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
LANGUAGE sql
SECURITY DEFINER
SET search_path = auth, public
AS $$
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
  ORDER BY COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at) DESC;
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
  DELETE FROM auth.sessions
    WHERE id = p_session_id
      AND user_id = p_user_id;
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$$;

-- revoke_other_account_sessions: verbatim from 20260902172744_account_session_authority_keep_default.sql
-- (the DEFAULT NULL version that is live), not the original in 20260902172411.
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
  DELETE FROM auth.sessions
    WHERE user_id = p_user_id
      AND (p_keep_session_id IS NULL OR id <> p_keep_session_id);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$$;
