-- =============================================================================
-- PROPOSED CORRECTIONS (2026-12-09) -- NOT APPLIED
--
-- Target: Supabase project sazhgaisyhkdbrooycdv (production, read-only review).
-- Status: NOT APPLIED. Nothing in this file has been executed against any
--         database. Review before running; do not apply via apply_migration
--         without a separate approval.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Part 1: storage_tombstones.own_tombstone_read is granted to PUBLIC
-- -----------------------------------------------------------------------------
--
-- Evidence (read-only catalog queries, 2026-12-09):
--   pg_policies:
--     schemaname=public, tablename=storage_tombstones,
--     policyname=own_tombstone_read, permissive=PERMISSIVE, roles={public},
--     cmd=SELECT, qual=((SELECT auth.uid() AS uid) = owner_id), with_check=NULL
--   information_schema.role_table_grants (public.storage_tombstones):
--     authenticated: SELECT
--     service_role: DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE
--     postgres: all privileges
--     anon: no grant; no PUBLIC table grant
--
-- Intent (migration 20260824111711_20260806120000_ocade_attachment_deletion.sql,
-- origin/claude/admiring-mccarthy-sep7hm): "Owners may CONFIRM their deletion,
-- and nothing else." The policy was meant for signed-in owners only.
--
-- Effect today: anon has no table privilege, so the PUBLIC role on the policy
-- does not expose rows to anon. The mismatch is still wrong: the policy should
-- name authenticated, matching the grant and the migration's stated intent.
--
-- No GRANT or REVOKE change is needed. authenticated already holds SELECT, and
-- no write privilege is granted to authenticated or anon.
--
-- Proposed SQL (NOT APPLIED):

BEGIN;

DROP POLICY IF EXISTS own_tombstone_read ON public.storage_tombstones;

CREATE POLICY own_tombstone_read
  ON public.storage_tombstones
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = owner_id);

COMMIT;

-- Post-apply verification (read-only, for the reviewer):
--   select policyname, roles, cmd, qual from pg_policies
--    where schemaname = 'public' and tablename = 'storage_tombstones';
--   -- expect roles = {authenticated}, cmd = SELECT


-- -----------------------------------------------------------------------------
-- Part 2: public tables with RLS enabled and no policy (16 tables)
-- -----------------------------------------------------------------------------
--
-- Production facts (read-only, 2026-12-09): all 16 have RLS enabled, 0 policies,
-- force-RLS off, and no table privilege for anon or authenticated. With RLS on
-- and no policy, client roles see nothing. Only the table owner, service_role
-- and roles with BYPASSRLS can reach these rows.
--
-- Intent, from the migration history on origin/claude/admiring-mccarthy-sep7hm
-- (git show; no checkout):
--
-- A. Deny-all intended, with explicit evidence in the migrations:
--    - ocade_staff              20260930093000_one_staff_authority.sql
--                               GRANT SELECT ... TO service_role only
--    - ocade_staff_invites      20260930093000_one_staff_authority.sql
--                               GRANT SELECT ... TO service_role only
--    - ocade_support_cases      20260930093000_one_staff_authority.sql
--                               GRANT SELECT ... TO service_role only
--    - ocade_mfa_recovery_codes 20260902155725_mfa_recovery_credentials.sql
--                               table comment: not a login factor, grants no
--                               account data access; hashes held server-side
--    - ocade_mfa_recovery_attempts 20260902155725_mfa_recovery_credentials.sql
--                               table comment: server-side guess counter
--    - ocade_generation_permits 20260910012454_commercial_generation_permits.sql
--                               table comment: written by the backend; usage
--                               metadata only
--    - ocade_device_usage_leases 20260910012747_offline_usage_leases.sql
--                               table comment: Ed25519-signed server allocations
--    - ocade_offline_usage_events 20260910012747_offline_usage_leases.sql
--                               table comment: device-signed append-only chain
--
-- B. Deny-all likely, no explicit statement in the migrations (server-side
--    ledger or admin tables, no client policy, no client grant):
--    - ocade_device_usage_keys          20260910012747_offline_usage_leases.sql
--    - ocade_offline_usage_allocations 20260910012747_offline_usage_leases.sql
--    - ocade_service_controls          20260929005258_jarvis_execution_control.sql
--    - ocade_service_control_events    20260929005258_jarvis_execution_control.sql
--    - ocade_admin_actions             20260929011930_admin_device_removal.sql
--
-- C. Undetermined from this branch. No CREATE TABLE and no RLS enable for these
--    in origin/claude/admiring-mccarthy-sep7hm migrations. Only an index
--    (20261206100231_production_actor_foreign_key_indexes.sql) or a read from a
--    function (20261207163859_approved_usage_policy.sql) appears. Their creating
--    migration may be absent from this branch. Check the production definition
--    and its owner before treating these as intended deny-all:
--    - ocade_push_subscriptions
--    - ocade_unlimited_grants
--    - ocade_usage_adjustments
--
-- MISSING_STATEMENTS.txt on the branch lists six migration rows with NULL
-- statements. None of the three tables in group C is created by those rows.
--
-- No SQL is proposed for Part 2. Groups A and B are deny-all by design, and
-- group C needs its creating migration located first.
