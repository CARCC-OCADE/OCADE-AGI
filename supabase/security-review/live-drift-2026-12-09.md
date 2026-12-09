# Live database drift check (2026-12-09)

Project: `sazhgaisyhkdbrooycdv` (production). Method: read-only `SELECT` and catalog queries through the Supabase `execute_sql` tool and `list_migrations`. No DDL, no writes, no migrations applied, no repo files other than this one touched.

Repo reference: `origin/claude/admiring-mccarthy-sep7hm` at `e720a0fe`. The migration list was read with `git ls-tree`, not a checkout.

## Summary

| Check | Result |
|---|---|
| Public tables | 42 |
| Public tables without RLS enabled | **0** |
| Public tables with RLS enabled but no policy (deny-all to anon/authenticated) | 16 |
| Policies | 37 across 26 tables |
| Policies with `USING (true)` | **0** |
| Policies missing a required `WITH CHECK` (INSERT, UPDATE, ALL) | **0** |
| SECURITY DEFINER functions checked | 63 |
| Executable by `anon` | **0** |
| Executable by `PUBLIC` | **0** |
| Executable by `authenticated` | 41 (intended per migrations; gating is in function bodies, not verified here) |
| Applied migration versions with no `.sql` in repo | **6** (documented in `supabase/migrations/MISSING_STATEMENTS.txt`) |
| Repo migration versions not applied | **0** |

## 1. Policies (`pg_policies`, schema `public`)

Expressions below are shortened where they repeat `(select auth.uid() as uid) = user_id`. Full text is in the live catalog.

| Table | Policy | Cmd | Roles | USING | WITH CHECK |
|---|---|---|---|---|---|
| activity_log | ocade_consolidated_delete | DELETE | authenticated | `user_id = uid AND created_at < now() - 30 days OR uid = user_id` | none (not needed) |
| activity_log | ocade_consolidated_insert | INSERT | authenticated | none | `uid = user_id` |
| activity_log | ocade_consolidated_select | SELECT | authenticated | `uid = user_id` | none |
| browser_grants | own grants | SELECT | authenticated | `uid = user_id` | none |
| compliance_audit_log | audit_log_self_select | SELECT | authenticated | `uid = user_id OR has_role(uid, 'admin')` | none |
| data_class_privacy | dcp_self_all | ALL | authenticated | `uid = user_id` | `uid = user_id` |
| devices | devices_self_read | SELECT | authenticated | `uid = user_id` | none |
| jarvis_activity | jarvis_activity_own | SELECT | authenticated | `uid = user_id` | none |
| jarvis_devices | jarvis_devices_own | SELECT | authenticated | `uid = user_id` | none |
| jarvis_memories | jarvis_memories_own | ALL | authenticated | `uid = user_id` | `uid = user_id` |
| jarvis_permissions | jarvis_permissions_own | ALL | authenticated | `uid = user_id` | `uid = user_id AND (device_id IS NULL OR device owned by uid)` |
| jarvis_schedules | jarvis_schedules_read_own | SELECT | authenticated | `uid = user_id` | none |
| jarvis_schedules | jarvis_schedules_remove_own | DELETE | authenticated | `uid = user_id` | none |
| jarvis_tasks | jarvis_tasks_own | ALL | authenticated | `uid = user_id` | `uid = user_id AND conversation owned by uid with surface 'jarvis' AND (device_id IS NULL OR active device owned by uid)` |
| legal_consent_receipts | Users read their own consent receipts | SELECT | authenticated | `uid = user_id` | none |
| legal_consent_receipts | Users record their own consent | INSERT | authenticated | none | `uid = user_id` |
| ocade_commercial_usage | ocade_commercial_usage_read | SELECT | authenticated | `uid = user_id OR has_role(uid, 'admin')` | none |
| ocade_conversations | own_conversations | ALL | authenticated | `uid = user_id` | `uid = user_id` |
| ocade_entitlement_grants | entitlement_grants_own_read | SELECT | authenticated | `user_id = uid` | none |
| ocade_library_items | ocade_library_items_delete_own | DELETE | authenticated | `user_id = uid` | none |
| ocade_library_items | ocade_library_items_insert_own | INSERT | authenticated | none | `user_id = uid` |
| ocade_library_items | ocade_library_items_select_own | SELECT | authenticated | `user_id = uid` | none |
| ocade_library_items | ocade_library_items_update_own | UPDATE | authenticated | `user_id = uid` | `user_id = uid` |
| ocade_messages | own_messages | ALL | authenticated | `uid = user_id AND parent conversation owned by uid` | same as USING |
| ocade_notification_preferences | ocade_notification_preferences_own_read | SELECT | authenticated | `uid = user_id` | none |
| ocade_notification_preferences | ocade_notification_preferences_own_update | UPDATE | authenticated | `uid = user_id` | `uid = user_id` |
| ocade_notification_preferences | ocade_notification_preferences_own_write | INSERT | authenticated | none | `uid = user_id` |
| ocade_notifications | ocade_notifications_own_read | SELECT | authenticated | `uid = user_id` | none |
| ocade_provider_credentials | own_provider_metadata | SELECT | authenticated | `user_id = uid` | none |
| ocade_staff_usage_limits | own_staff_limits | SELECT | authenticated | `user_id = uid` | none |
| profiles | ocade_consolidated_insert | INSERT | authenticated | none | `uid = id` |
| profiles | ocade_consolidated_select | SELECT | authenticated | `has_role(uid, 'admin') OR uid = id` | none |
| profiles | ocade_consolidated_update | UPDATE | authenticated | `uid = id` | `uid = id` |
| storage_tombstones | own_tombstone_read | SELECT | **public** | `uid = owner_id` | none |
| user_private_records | upr_self_all | ALL | authenticated | `uid = user_id` | `uid = user_id` |
| user_roles | ocade_consolidated_select | SELECT | authenticated | `has_role(uid, 'admin') OR uid = user_id` | none |
| user_settings | user_settings_self_all | ALL | authenticated | `uid = user_id` | `uid = user_id` |

Notes:
- No policy uses `USING (true)`.
- Every ALL and UPDATE policy has a `WITH CHECK`. Every INSERT policy has a `WITH CHECK`.
- `storage_tombstones.own_tombstone_read` is granted to role `PUBLIC`, not `authenticated`. Anonymous requests get `auth.uid() = NULL`, so it returns no rows. The grant is still broader than the other policies need.

## 2. RLS enabled per public table

All 42 public tables have `relrowsecurity = true`. `ocade_library_items` also has `relforcerowsecurity = true`. The other 41 tables do not force RLS, so the table owner bypasses it.

Tables with RLS enabled and no policy (deny-all to anon and authenticated, reachable only by the owner or service role):
`ocade_admin_actions`, `ocade_device_usage_keys`, `ocade_device_usage_leases`, `ocade_generation_permits`, `ocade_mfa_recovery_attempts`, `ocade_mfa_recovery_codes`, `ocade_offline_usage_allocations`, `ocade_offline_usage_events`, `ocade_push_subscriptions`, `ocade_service_control_events`, `ocade_service_controls`, `ocade_staff`, `ocade_staff_invites`, `ocade_support_cases`, `ocade_unlimited_grants`, `ocade_usage_adjustments`.

These look intentional, since they hold staff, MFA and usage data that clients reach only through SECURITY DEFINER functions. Intent was not verified against the migrations.

## 3. SECURITY DEFINER functions (`has_function_privilege`)

Anon and PUBLIC have EXECUTE on none of the 63 functions.

Executable by `authenticated` (41):
`has_role(uuid,app_role)`, `ocade_admin_remove_device(uuid,text)`, `ocade_case_close(uuid,text)`, `ocade_case_messages(uuid,uuid)`, `ocade_case_open(uuid,text,integer)`, `ocade_factor_added_since_sign_in(boolean)`, `ocade_grant_entitlement(uuid,text,text,integer)`, `ocade_grant_unlimited(uuid,timestamptz,text)`, `ocade_mark_all_notifications_read()`, `ocade_mark_notification_read(uuid)`, `ocade_my_computers()`, `ocade_my_entitlement_grant()`, `ocade_my_staff()`, `ocade_my_usage()`, `ocade_owner_staff_limits()`, `ocade_push_subscribe(text,text,text)`, `ocade_push_unsubscribe(text)`, `ocade_read_service_controls()`, `ocade_revoke_entitlement(uuid,text)`, `ocade_revoke_my_computer(uuid)`, `ocade_revoke_unlimited(uuid,text)`, `ocade_save_notification_preferences(boolean,jsonb,jsonb)`, `ocade_session_meets_second_factor()`, `ocade_set_service_control(text,boolean,text)`, `ocade_set_staff_usage_limits(uuid,integer,integer,integer,integer,integer)`, `ocade_staff_adjust_usage(uuid,text,text,bigint,text)`, `ocade_staff_begin_account_deletion(uuid,text,text)`, `ocade_staff_can(text)`, `ocade_staff_end_all_sessions(text)`, `ocade_staff_end_customer_sessions(uuid,text)`, `ocade_staff_grant(text,text,text)`, `ocade_staff_reset_second_factor(uuid,text)`, `ocade_staff_revoke(uuid,text)`, `ocade_staff_role_defaults()`, `ocade_staff_set_permissions(uuid,text[],text[],text)`, `ocade_staff_suspend_account(uuid,boolean,text)`, `ocade_staff_transfer_ownership(uuid,text,boolean)`, `ocade_staff_withdraw_invite(uuid,text)`, `ocade_two_step_set_up_in_this_sign_in()`, `register_browser_device_for_current_user(text,device_kind,text,text,text)`, `revoke_device_for_current_user(uuid)`.

Not executable by anon, authenticated or PUBLIC (22):
`enforce_device_cap()`, `handle_new_user()`, `ocade_account_unlimited(uuid)`, `ocade_active_entitlement_grant(uuid)`, `ocade_bootstrap_primary_owner(text)`, `ocade_cleanup_provider_secret()`, `ocade_consume_mfa_recovery_code(uuid,text,integer,integer,integer)`, `ocade_count_mfa_recovery_codes(uuid)`, `ocade_delete_provider_key(uuid)`, `ocade_list_account_sessions(uuid)`, `ocade_provider_key_metadata(uuid)`, `ocade_read_provider_key(uuid)`, `ocade_record_notification(uuid,text,text,text,text,text,jsonb)`, `ocade_replace_mfa_recovery_codes(uuid,text[])`, `ocade_revoke_account_session(uuid,uuid)`, `ocade_revoke_other_account_sessions(uuid,uuid)`, `ocade_save_provider_key(uuid,text)`, `ocade_session_has_verified_factor()`, `ocade_session_is_live(uuid,uuid)`, `ocade_set_notification_delivery(uuid,text,text)`, `rls_auto_enable()`, `tombstone_deleted_library_item()`.

Not verified here: whether each `authenticated`-executable body checks `auth.uid()` or the staff/owner role before acting. That needs a `pg_get_functiondef` pass, which this check did not run.

## 4. Migration versions: live vs repo

Live `list_migrations` returned 148 versions. Repo `supabase/migrations/` has 142 `.sql` files plus `MISSING_STATEMENTS.txt`. The two sets match on version and name for 142 entries.

Applied in the live database, no `.sql` in repo (6):

| Version | Name |
|---|---|
| 20261001095000 | a_factor_added_after_signing_in_needs_a_new_sign_in |
| 20261001095200 | two_step_set_up_in_this_sign_in |
| 20261001096000 | staff_act_within_their_own_reach |
| 20261001096100 | a_profile_address_is_the_sign_in_address |
| 20261002090000 | owner_customer_operations |
| 20261003090000 | owner_and_staff_consoles_on_ocade_in |

These are the six rows listed in `supabase/migrations/MISSING_STATEMENTS.txt`. That file says the live rows have a NULL `statements` column, so no SQL body exists to commit. The drift is documented, but the SQL for these changes is not in the repo.

In repo, not applied: none.

Non-migration file in the folder: `supabase/migrations/MISSING_STATEMENTS.txt`. The Supabase CLI ignores non-`.sql` files, so this is only a risk for tools that glob the directory.
