# Supabase RPC and RLS review (production snapshot, 2026-12-09)

Read-only review of project `sazhgaisyhkdbrooycdv`. No DDL was applied.

## Method

- Function bodies: `supabase/security-review/functions.sql` (63 `SECURITY DEFINER` functions in `public`).
- Grants: `has_function_privilege` for `anon` and `authenticated` on every `public` SECURITY DEFINER function.
- Advisors: `get_advisors` type `security`.

## Results

| Check | Result |
|---|---|
| `anon` EXECUTE on any public SECURITY DEFINER function | None. All return false. |
| `authenticated` EXECUTE on SECURITY DEFINER functions | 41 functions (advisor lint 0029). |
| Authenticated-callable functions whose body has no `auth.uid()` and no staff check | 2 flagged by the snapshot header. Both gate on staff permission (`ocade_staff_can('staff.manage')`, `private.ocade_staff_has(...)`). Not unguarded. |
| RLS enabled, no policy (lint 0008) | 16 tables. Deny-by-default for `anon` and `authenticated`. Access only through SECURITY DEFINER RPCs or the service role. |
| Leaked-password protection (lint auth) | Disabled. Free plan does not provide it. Residual risk, not fixed. |

## Decisions

- No grant revoked in this pass. Each authenticated-callable function either checks `auth.uid()` or a staff permission in its body, or is used by an RLS policy (`has_role`). Revoking would break the customer or staff surface without closing a reachable gap.
- `ocade_read_service_controls` (flagged in the snapshot review) requires `execution.manage` or `health.read`. Accepted.
- `has_role` stays executable by `authenticated`: RLS policies call it as the querying user.
- Follow-up: the 41 authenticated-callable definers should move to `SECURITY INVOKER` or a narrower schema when each caller is migrated. Tracked, not done here.

## Residual risk

- Leaked-password protection unavailable on the free plan. Not claimed as equivalent.
- Advisors and this review are a point-in-time snapshot. Re-run `get_advisors` after any migration.
