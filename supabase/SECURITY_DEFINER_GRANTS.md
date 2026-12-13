# SECURITY DEFINER EXECUTE grants

Scope: the Supabase advisor warning that SECURITY DEFINER functions are executable by `authenticated`.
Migration: `migrations/20261213100400_revoke_security_definer_execute.sql`. Test: `tests/security_definer_grants.sql`.

This file covers only what HEAD defines. The advisor reports 41 functions. HEAD defines 20 SECURITY DEFINER
functions (19 excluding one trigger function). The other names come from migrations that predate this checkout
and are not visible here, so they are unverified and are not classified below.

## Revoked (repo-verified): 1

| Function | Why revoked |
|---|---|
| `private.ocade_usage_unlimited(uuid)` | Never granted explicitly, so PUBLIC (and so anon and authenticated) kept the default EXECUTE. Its only callers are the definer functions `ocade_policy_for_user` and `ocade_account_unlimited`, which run as owner. No client, edge function or RLS policy calls it. `service_role` keeps EXECUTE. |

## Kept as authenticated (repo-verified): 5

| Function | Why kept |
|---|---|
| `public.ocade_my_usage()` | Client RPC in `apps/account-portal/client.ts`. |
| `public.ocade_my_computers()` | Client RPC in `apps/account-portal/client.ts`. |
| `public.ocade_revoke_my_computer(uuid)` | Client RPC in `apps/account-portal/client.ts`. |
| `public.ocade_owner_staff_limits()` | Client RPC in `apps/account-portal/client.ts`. The function enforces the staff gate. |
| `public.ocade_set_staff_usage_limits(uuid,int,int,int,int,int)` | Client RPC in `apps/account-portal/client.ts`. The function enforces the owner gate. |

## Kept as authenticated (production-only, not defined in HEAD): 3

| Function | Why kept |
|---|---|
| `public.has_role(uuid, app_role)` | RLS policies call it as the querying user. The existing `rpc_grants_and_staff_gates` test asserts this grant. |
| `public.ocade_delete_all_library_items` | Client RPC in `apps/customer-web/src/lib/library/library.functions.ts`. |
| `public.ocade_session_meets_second_factor` | Client RPC in `apps/customer-web/src/lib/security/session-guard.ts`. |

## Already service_role only (no change needed): 13

Granted to `service_role` only, with `public`, `anon` and `authenticated` revoked by earlier migrations:
`ocade_save_provider_key`, `ocade_read_provider_key`, `ocade_provider_key_metadata`,
`ocade_delete_provider_key`, `ocade_account_unlimited`, `ocade_claim_generation_transport`,
`ocade_finalize_generation_permit`, `ocade_read_model_registry`, `ocade_read_provider_usage`,
`ocade_increment_provider_usage`, `private.ocade_policy_for_user`, `private.ocade_check_online_quota`,
`private.ocade_check_offline_quota`.

## Trigger function (not client-callable): 1

`public.ocade_cleanup_provider_secret()` returns trigger. PostgREST cannot call it, and it has no authenticated grant.

## Not in scope (SECURITY INVOKER)

`public.ocade_acquire_generation_permit` and `public.ocade_allocate_offline_usage` are redefined by
`CREATE OR REPLACE` without `SECURITY DEFINER`, so they run as the caller. They still have default PUBLIC
EXECUTE. They call `private.ocade_policy_for_user`, which is service_role only, so non-service callers already
fail inside them. They take `p_user_id` as an argument and do not check `auth.uid()`. Follow-up: revoke them
from PUBLIC, anon and authenticated, and grant them to service_role, in a separate change.
