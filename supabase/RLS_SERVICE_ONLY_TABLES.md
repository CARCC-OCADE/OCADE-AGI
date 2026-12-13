# Service-only tables (RLS enabled, no client policy)

Supabase advisor INFO: tables with RLS enabled and no policy. These are service-only by design:
`anon`, `authenticated` and `PUBLIC` have no table privilege, and `service_role` (which bypasses RLS)
is the only caller. Decisions below were made from the migrations and functions on HEAD.

Scope and limits:

- Migrations on HEAD do not create the 16 tables in the test list. `supabase/README.md` says the
  prior migration history predates this checkout. "Creating migration" below is therefore the
  earliest migration on HEAD that references the table, or "not on HEAD".
- HEAD does not show RLS state for those tables. The live catalog (`relrowsecurity`, `pg_policies`)
  was not queried here. Confirm against production with a read-only catalog query.
- Edge function readers are RPCs only. `supabase/functions/**` calls no table directly with `.from()`.

## Tables

| Table | Creating migration (HEAD) | Reader / writer on HEAD | Decision |
|---|---|---|---|
| `ocade_staff` | not on HEAD (referenced by `20261207164000`) | DEFINER RPCs: `ocade_owner_staff_limits` (authenticated), `ocade_set_staff_usage_limits` (authenticated), `private.ocade_policy_for_user`, `private.ocade_usage_unlimited` | Service-only by design. Access is through DEFINER RPCs with caller gates. Keep. |
| `ocade_unlimited_grants` | not on HEAD (referenced by `20261207164000`) | `private.ocade_usage_unlimited` (DEFINER), reached from `public.ocade_account_unlimited` (`20261213100000`, service_role) | Service-only by design. Keep. |
| `ocade_generation_permits` | not on HEAD (referenced by `20261207164000`) | DEFINER: `ocade_my_usage` (authenticated), `ocade_check_online_quota`, `ocade_claim_generation_transport` and `ocade_finalize_generation_permit` (service_role). INVOKER: `public.ocade_acquire_generation_permit` (`20261207164100`) and the private verification variant (`20261207164030`) | Service-only by design. Keep. See finding 2. |
| `ocade_device_usage_leases` | not on HEAD (referenced by `20261207164000`) | Read by DEFINER `ocade_my_usage` and `ocade_check_offline_quota`. Written by INVOKER allocate functions (`20261207164100`, `20261207164030`) | Service-only by design. Keep. |
| `ocade_device_usage_keys` | not on HEAD (referenced by `20261207164100`) | INVOKER `ocade_allocate_offline_usage` only (`20261207164100`, `20261207164030`) | Service-only by design. Keep. |
| `ocade_offline_usage_allocations` | not on HEAD (referenced by `20261207164100`) | INVOKER `ocade_allocate_offline_usage` only | Service-only by design. Keep. |
| `ocade_offline_usage_events` | not on HEAD | None on HEAD | Service-only by design (name implies server-written). Keep. No code on HEAD; owner to confirm. |
| `ocade_service_controls` | not on HEAD (FK index in `20261206100231`) | None on HEAD beyond the FK index | Service-only by design (operator control plane). Keep. |
| `ocade_service_control_events` | not on HEAD (FK index in `20261206100231`) | None on HEAD beyond the FK index | Service-only by design (audit of controls). Keep. |
| `ocade_usage_adjustments` | not on HEAD (FK index in `20261206100231`) | None on HEAD beyond the FK index | Service-only by design (operator adjustments). Keep. |
| `ocade_admin_actions` | not on HEAD | None on HEAD | Service-only by design (admin audit log). Keep. |
| `ocade_mfa_recovery_codes` | not on HEAD | None on HEAD | Service-only by design (credential material must never be client-readable). Keep. Finding 3. |
| `ocade_mfa_recovery_attempts` | not on HEAD | None on HEAD | Service-only by design (name implies server-side state). Keep. Finding 3. |
| `ocade_push_subscriptions` | not on HEAD | None on HEAD | Keep service-only until the client path is verified. Finding 4. |
| `ocade_staff_invites` | not on HEAD | None on HEAD | Keep service-only until the invite path is verified. Finding 4. |
| `ocade_support_cases` | not on HEAD | None on HEAD | Keep service-only until the submission path is verified. Finding 4. |
| `ocade_model_registry` | `20261213100300_model_registry_and_provider_usage.sql` | `ocade_read_model_registry` (service_role) via `supabase/functions/ocade-intelligence/index.ts` | Service-only by design, documented in the migration header. Keep. Added to the test list in this change. |
| `ocade_provider_usage` | `20261213100300_model_registry_and_provider_usage.sql` | `ocade_read_provider_usage`, `ocade_increment_provider_usage` (service_role) via `ocade-intelligence/index.ts` | Service-only by design, documented in the migration header. Keep. Added to the test list in this change. |

Not in scope (they have policies): `ocade_provider_credentials` (`20261207161000`, own-row
metadata policy) and `ocade_staff_usage_limits` (`20261207164000`, own-row select policy).

## Findings

1. Counts. Of the 16 tables in `supabase/tests/service_only_tables.sql` on HEAD: 6 have a reader or
   writer in HEAD functions, 3 are referenced only by FK indexes, and 7 have no reference on HEAD at
   all. No table was judged accidentally unreachable from HEAD alone.
2. Public-schema INVOKER functions. `public.ocade_acquire_generation_permit` and
   `public.ocade_allocate_offline_usage` (`20261207164100`) are SECURITY INVOKER with no explicit
   `REVOKE` from PUBLIC, so they keep the default PUBLIC execute. Anon or authenticated callers stop at
   the revoked table privileges (42501), so no data is exposed. They should still be revoked from
   `PUBLIC, anon, authenticated` for parity with the private variants in `20261207164040`. Not changed here.
3. MFA recovery tables. No HEAD code reads or verifies recovery codes. If the recovery flow must run
   for a signed-out user, it needs a DEFINER RPC with its own caller checks. Do not add a client policy.
4. Possibly accidental unreachability. `ocade_push_subscriptions`, `ocade_staff_invites` and
   `ocade_support_cases` have no reader or writer on HEAD. If a browser or the customer app writes
   them directly with a user JWT, that write is denied by design and the feature is broken. Verify the
   client path in the owning repo. The fix is a DEFINER RPC, not a policy on the table.

## Test

`supabase/tests/service_only_tables.sql` covers all 18 tables in this document. It proves denial for
`anon` and `authenticated` (read and write) and proves `service_role` can read. It runs against a
database where every file in `supabase/migrations` is applied, and it rolls back. Do not run it
against production.
