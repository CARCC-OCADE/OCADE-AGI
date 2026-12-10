-- Adds the caller check the account session RPCs were missing. Pending draft; not applied to any Supabase project.
--
-- Replaces, with the same signatures and return types:
--   ocade_list_account_sessions(p_user_id)            from 20260902172411
--   ocade_revoke_account_session(p_user_id, p_session_id) from 20260902172411
--   ocade_revoke_other_account_sessions(p_user_id, p_keep_session_id DEFAULT NULL) from 20260902172744
--
-- Each one now:
--   - raises 42501 when auth.uid() is null (no user JWT);
--   - returns or deletes only rows where user_id = p_user_id AND user_id = auth.uid(). A mismatched
--     p_user_id matches no row: an empty list, or 0 removed.
--
-- list changes from LANGUAGE sql to plpgsql so it can raise. Its columns stay qualified with s.,
-- because the RETURNS TABLE names are plpgsql variables inside the body.
--
-- Grants are not changed. CREATE OR REPLACE keeps the existing ACL, which is EXECUTE for service_role
-- only. Do not apply until callers send a user JWT and authenticated is granted EXECUTE, or every
-- service-role caller (docs/customer-contract.md, sessions.functions and staff.functions) hits the raise.
--
-- ocade_session_is_live is deliberately unchanged: it neither lists nor revokes.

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
  IF auth.uid() IS NULL THEN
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
    AND s.user_id = auth.uid()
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
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ocade_revoke_account_session: no authenticated user' USING ERRCODE = '42501';
  END IF;

  DELETE FROM auth.sessions
    WHERE id = p_session_id
      AND user_id = p_user_id
      AND user_id = auth.uid();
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
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ocade_revoke_other_account_sessions: no authenticated user' USING ERRCODE = '42501';
  END IF;

  DELETE FROM auth.sessions
    WHERE user_id = p_user_id
      AND user_id = auth.uid()
      AND (p_keep_session_id IS NULL OR id <> p_keep_session_id);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$$;
