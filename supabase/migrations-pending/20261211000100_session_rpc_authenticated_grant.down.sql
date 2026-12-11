-- Reverses 20261211000100_session_rpc_authenticated_grant.sql: authenticated loses EXECUTE.
-- The function bodies stay as 20261210000500_session_rpc_auth.sql (or the originals, if that draft is not applied);
-- both only need service_role once the grant is gone. Roll that draft back with its own .down.sql.
REVOKE EXECUTE ON FUNCTION public.ocade_list_account_sessions(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.ocade_revoke_account_session(uuid, uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.ocade_revoke_other_account_sessions(uuid, uuid) FROM authenticated;
