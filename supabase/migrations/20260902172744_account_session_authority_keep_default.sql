-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260902172744
-- name: account_session_authority_keep_default
-- ---- BEGIN STATEMENTS ----
-- "Keep nothing" is expressed by OMITTING the argument rather than by passing a
-- null the generated client types would have to be cast around. Revoking every
-- session is the same statement with nothing kept.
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

REVOKE ALL ON FUNCTION public.ocade_revoke_other_account_sessions(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_other_account_sessions(UUID, UUID) TO service_role;
