-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260902172411
-- name: account_session_authority
-- ---- BEGIN STATEMENTS ----
-- Real authenticated sessions, as PLAN.md §C requires them.
--
-- OCADE's Security page listed approved DEVICES. A device row survives a
-- sign-out; a session is the thing that can read the account right now.
--
-- auth.sessions lives outside the public schema, so PostgREST cannot reach it
-- and the service-role client cannot select from it. The admin signOut endpoint
-- takes the JWT of the session being ended, so it can neither list sessions nor
-- revoke a named one.
--
-- OWNERSHIP IS IN THE WHERE CLAUSE, NOT A CHECK ABOVE IT. A session id
-- belonging to somebody else matches no row and revokes nothing.
--
-- Deleting a session row is a real revocation: auth.refresh_tokens and
-- auth.mfa_amr_claims both reference it ON DELETE CASCADE.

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

CREATE OR REPLACE FUNCTION public.ocade_revoke_other_account_sessions(
  p_user_id UUID,
  p_keep_session_id UUID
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

CREATE OR REPLACE FUNCTION public.ocade_session_is_live(
  p_user_id UUID,
  p_session_id UUID
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = auth, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = p_session_id
      AND s.user_id = p_user_id
      AND (s.not_after IS NULL OR s.not_after > now())
  );
$$;

REVOKE ALL ON FUNCTION public.ocade_list_account_sessions(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_list_account_sessions(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.ocade_revoke_account_session(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_account_session(UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.ocade_revoke_other_account_sessions(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_other_account_sessions(UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.ocade_session_is_live(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_session_is_live(UUID, UUID) TO service_role;

COMMENT ON FUNCTION public.ocade_list_account_sessions(UUID) IS
  'Real authenticated sessions for one account, from auth.sessions. Distinct from ocade_devices, which records approved devices and outlives a sign-out. Returns no token or refresh material.';
