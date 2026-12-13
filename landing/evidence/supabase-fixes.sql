-- Reviewed fix SQL for Supabase project sazhgaisyhkdbrooycdv. NOT APPLIED.
-- Source: audit C09, each finding re-verified read-only (select/advisors) before writing.
-- Run in a transaction, in a staging branch first.

-- =====================================================================
-- 1. investor_leads anon INSERT tightening
-- Verified state: columns = id, email, created_at. Table already has
--   CHECK (length(email) 5..254 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
--   UNIQUE INDEX on lower(email); 0 duplicate rows; 1 row total.
-- Policy investor_leads_public_insert: INSERT to {anon,authenticated}, WITH CHECK (true).
-- CORRECTION to C09 M2: its octet_length(investor_leads::text) check is redundant
-- (email already bounded to 254) and dropping the policy would break the public form.
-- What is still loose: anon may supply id and created_at (spoofed timestamps, chosen ids)
-- because it holds table-level INSERT. Fix = column-level grant + explicit check.
-- anon/authenticated have no SELECT policy for non-owners, so INSERT ... RETURNING and
-- upsert (ON CONFLICT DO UPDATE) already fail for them: the "no returning" goal holds.
-- Client must use `Prefer: return=minimal` (supabase-js insert() without .select()).
-- RISKS: a client that sends id/created_at in the payload gets 42501 permission denied.
--   Duplicate email submits return 23505 (unique); app should treat as success.
--   This does NOT rate limit; add captcha/edge-function throttling separately.
begin;
revoke insert on public.investor_leads from anon, authenticated;
grant insert (email) on public.investor_leads to anon, authenticated;

drop policy if exists investor_leads_public_insert on public.investor_leads;
create policy investor_leads_public_insert on public.investor_leads
  for insert to anon, authenticated
  with check (
    length(email) between 5 and 254
    and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  );
commit;
-- Rollback:
--   grant insert on public.investor_leads to anon, authenticated;
--   alter policy investor_leads_public_insert on public.investor_leads with check (true);

-- =====================================================================
-- 2. storage_tombstones policy role
-- Verified: own_tombstone_read is SELECT to {public}, qual (select auth.uid()) = owner_id.
-- Table grants: only `authenticated` SELECT (anon has none), so no current leak;
-- this is hygiene so the policy matches the grant.
-- RISK: none for signed-in users; anon never had access.
begin;
drop policy if exists own_tombstone_read on public.storage_tombstones;
create policy own_tombstone_read on public.storage_tombstones
  for select to authenticated
  using ((select auth.uid()) = owner_id);
commit;

-- =====================================================================
-- 3. SECURITY DEFINER functions in schema public needing body review
-- (names only; 60 exist, verified via pg_proc.prosecdef). Check each body enforces
-- auth.uid() / ocade_staff_can() and has pinned search_path. Do NOT blanket revoke.
-- Staff / privileged (review first):
--   ocade_staff_adjust_usage, ocade_staff_begin_account_deletion, ocade_staff_can,
--   ocade_staff_end_all_sessions, ocade_staff_end_customer_sessions, ocade_staff_grant,
--   ocade_staff_reset_second_factor, ocade_staff_revoke, ocade_staff_role_defaults,
--   ocade_staff_set_permissions, ocade_staff_suspend_account,
--   ocade_staff_transfer_ownership, ocade_staff_withdraw_invite,
--   ocade_bootstrap_primary_owner, ocade_grant_entitlement, ocade_revoke_entitlement,
--   ocade_grant_unlimited, ocade_revoke_unlimited, ocade_set_service_control,
--   ocade_set_staff_usage_limits, ocade_admin_remove_device, ocade_owner_staff_limits,
--   ocade_case_close, ocade_case_messages, ocade_case_open
-- Secrets / MFA / sessions:
--   ocade_read_provider_key, ocade_save_provider_key, ocade_delete_provider_key,
--   ocade_provider_key_metadata, ocade_cleanup_provider_secret,
--   ocade_consume_mfa_recovery_code, ocade_count_mfa_recovery_codes,
--   ocade_replace_mfa_recovery_codes, ocade_list_account_sessions,
--   ocade_revoke_account_session, ocade_revoke_other_account_sessions,
--   ocade_session_is_live, ocade_session_has_verified_factor,
--   ocade_session_meets_second_factor, ocade_factor_added_since_sign_in,
--   ocade_two_step_set_up_in_this_sign_in
-- User-self / misc:
--   ocade_account_unlimited, ocade_active_entitlement_grant, ocade_my_computers,
--   ocade_my_entitlement_grant, ocade_my_staff, ocade_my_usage, ocade_read_service_controls,
--   ocade_record_notification, ocade_mark_all_notifications_read,
--   ocade_mark_notification_read, ocade_save_notification_preferences,
--   ocade_set_notification_delivery, ocade_push_subscribe, ocade_push_unsubscribe,
--   ocade_revoke_my_computer, register_browser_device_for_current_user,
--   revoke_device_for_current_user
-- Trigger/internal (should not be RPC-callable):
--   enforce_device_cap, handle_new_user, rls_auto_enable, tombstone_deleted_library_item
-- Used inside RLS: has_role (keep executable by authenticated).
--
-- Inspect bodies with:
--   select p.oid::regprocedure, p.proconfig, pg_get_functiondef(p.oid)
--   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--   where n.nspname='public' and p.prosecdef;
-- Check exposure with:
--   select p.oid::regprocedure, has_function_privilege('anon',p.oid,'execute') anon,
--          has_function_privilege('authenticated',p.oid,'execute') authed
--   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--   where n.nspname='public' and p.prosecdef;
-- Per-function remediation template (only for server-only fns, after confirming the app
-- does not call them via rpc(); RISK: breaks any authenticated client caller):
--   revoke execute on function public.<fn>(<args>) from public, anon, authenticated;
--   grant  execute on function public.<fn>(<args>) to service_role;
