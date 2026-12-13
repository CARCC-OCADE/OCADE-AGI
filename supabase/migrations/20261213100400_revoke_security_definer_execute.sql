-- Least-privilege EXECUTE for SECURITY DEFINER helpers that no client, edge function or RLS policy
-- calls as the authenticated role. See supabase/SECURITY_DEFINER_GRANTS.md for the kept set.
--
-- Privileges only: no table, row, policy or function body is changed. Idempotent: re-running
-- revokes nothing new. service_role is granted explicitly after the revoke, because the
-- revoke from PUBLIC would otherwise remove the access it inherited.

-- Read only by the definer functions ocade_policy_for_user and ocade_account_unlimited, which run
-- as the owner and so do not need a grant. Nothing calls it as a client role.
revoke all on function private.ocade_usage_unlimited(uuid) from public, anon, authenticated;
grant execute on function private.ocade_usage_unlimited(uuid) to service_role;
