# Supabase advisors report: 2026-12-10

Project: `sazhgaisyhkdbrooycdv`
Source: Supabase MCP `get_advisors` (types `security` and `performance`), read-only.
Context: `list_tables` (public schema, 42 tables, all with RLS enabled) and `list_migrations` (latest version `20261207191706`, `my_computers`) were also read. No DDL, DML, migration or function deploy was run, and no customer data was written anywhere. No refusals were returned by any tool.

Levels are as the advisor reports them. Remediation text is the advisor's own; the linked URL is the Supabase database linter page for that lint.

## Summary

| Type | Level | Lints | Findings |
|---|---|---|---|
| security | WARN | 2 | 42 |
| security | INFO | 1 | 16 |
| performance | INFO | 1 | 10 |
| performance | WARN | 0 | 0 |

Total: 4 lint types, 68 findings. No ERROR-level findings.

## Security

### 1. `authenticated_security_definer_function_executable` (WARN, 41 findings)

Advisor description: detects `SECURITY DEFINER` functions callable by signed-in users. Revoke `EXECUTE`, switch the function to `SECURITY INVOKER`, or move it out of the exposed API schema if signed-in users should not call it.
Remediation: https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable

Each function below is exposed to the `authenticated` role through `/rest/v1/rpc/<name>`. The advisor's per-finding remediation is: "Revoke `EXECUTE` or switch it to `SECURITY INVOKER` if that is not intentional."

| # | Affected object (`public.`) | Arguments |
|---|---|---|
| 1 | `has_role` | `_user_id uuid, _role public.app_role` |
| 2 | `ocade_admin_remove_device` | `device uuid, remove_reason text` |
| 3 | `ocade_case_close` | `p_case uuid, p_reason text` |
| 4 | `ocade_case_messages` | `p_case uuid, p_conversation uuid` |
| 5 | `ocade_case_open` | `p_customer uuid, p_reason text, p_hours integer` |
| 6 | `ocade_factor_added_since_sign_in` | `p_unverified_too boolean` |
| 7 | `ocade_grant_entitlement` | `target_user uuid, grant_tier text, grant_reason text, days integer` |
| 8 | `ocade_grant_unlimited` | `p_user uuid, p_until timestamptz, p_reason text` |
| 9 | `ocade_mark_all_notifications_read` | none |
| 10 | `ocade_mark_notification_read` | `p_notification_id uuid` |
| 11 | `ocade_my_computers` | none |
| 12 | `ocade_my_entitlement_grant` | none |
| 13 | `ocade_my_staff` | none |
| 14 | `ocade_my_usage` | none |
| 15 | `ocade_owner_staff_limits` | none |
| 16 | `ocade_push_subscribe` | `p_endpoint text, p_p256dh text, p_auth text` |
| 17 | `ocade_push_unsubscribe` | `p_endpoint text` |
| 18 | `ocade_read_service_controls` | none |
| 19 | `ocade_revoke_entitlement` | `grant_id uuid, revoke_reason text` |
| 20 | `ocade_revoke_my_computer` | `p_device uuid` |
| 21 | `ocade_revoke_unlimited` | `p_user uuid, p_reason text` |
| 22 | `ocade_save_notification_preferences` | `p_mute_optional boolean, p_quiet_hours jsonb, p_categories jsonb` |
| 23 | `ocade_session_meets_second_factor` | none |
| 24 | `ocade_set_service_control` | `control_key text, pause boolean, change_reason text` |
| 25 | `ocade_set_staff_usage_limits` | `target_user uuid, chat_session integer, work_session integer, shared_session integer, weekly integer, offline_session integer` |
| 26 | `ocade_staff_adjust_usage` | `p_user uuid, p_surface text, p_window_kind text, p_delta_hundredths bigint, p_reason text` |
| 27 | `ocade_staff_begin_account_deletion` | `p_user uuid, p_email text, p_reason text` |
| 28 | `ocade_staff_can` | `p_permission text` |
| 29 | `ocade_staff_end_all_sessions` | `p_reason text` |
| 30 | `ocade_staff_end_customer_sessions` | `p_user uuid, p_reason text` |
| 31 | `ocade_staff_grant` | `p_email text, p_role text, p_reason text` |
| 32 | `ocade_staff_reset_second_factor` | `p_user uuid, p_reason text` |
| 33 | `ocade_staff_revoke` | `p_user uuid, p_reason text` |
| 34 | `ocade_staff_role_defaults` | none |
| 35 | `ocade_staff_set_permissions` | `p_user uuid, p_granted text[], p_denied text[], p_reason text` |
| 36 | `ocade_staff_suspend_account` | `p_user uuid, p_suspend boolean, p_reason text` |
| 37 | `ocade_staff_transfer_ownership` | `p_to uuid, p_reason text, p_stay_owner boolean` |
| 38 | `ocade_staff_withdraw_invite` | `p_invite uuid, p_reason text` |
| 39 | `ocade_two_step_set_up_in_this_sign_in` | none |
| 40 | `register_browser_device_for_current_user` | `_browser_install_id text, _kind public.device_kind, _name text, _origin text, _user_agent text` |
| 41 | `revoke_device_for_current_user` | `_device_id uuid` |

Note for triage: the staff, admin and entitlement functions (rows 2 to 8, 21, 25 to 38) are the operator surface. Whether `authenticated` should be able to call them is a question for the owner of the access model; this report does not decide it.

### 2. `rls_enabled_no_policy` (INFO, 16 findings)

Advisor description: detects tables where RLS is enabled but no policies exist. With no policy, the table is closed to `anon` and `authenticated`, so it is reachable only by roles that bypass RLS (for example the service role or the table owner).
Remediation: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy

| # | Affected object (`public.`) |
|---|---|
| 1 | `ocade_admin_actions` |
| 2 | `ocade_device_usage_keys` |
| 3 | `ocade_device_usage_leases` |
| 4 | `ocade_generation_permits` |
| 5 | `ocade_mfa_recovery_attempts` |
| 6 | `ocade_mfa_recovery_codes` |
| 7 | `ocade_offline_usage_allocations` |
| 8 | `ocade_offline_usage_events` |
| 9 | `ocade_push_subscriptions` |
| 10 | `ocade_service_control_events` |
| 11 | `ocade_service_controls` |
| 12 | `ocade_staff` |
| 13 | `ocade_staff_invites` |
| 14 | `ocade_support_cases` |
| 15 | `ocade_unlimited_grants` |
| 16 | `ocade_usage_adjustments` |

Advisor remediation: add policies for the intended access path, or confirm the table is meant to be reached only through server-side roles. Some of these tables carry comments in `list_tables` describing server-only use (for example `ocade_mfa_recovery_codes`, `ocade_mfa_recovery_attempts`), so the finding may be intentional for those.

### 3. `auth_leaked_password_protection` (WARN, 1 finding)

Advisor description: leaked password protection (HaveIBeenPwned check) is disabled in Supabase Auth.
Affected object: Auth (`type: auth`, `entity: Auth`).
Remediation: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
Advisor remediation: enable leaked password protection in the Auth settings.

## Performance

### 4. `unused_index` (INFO, 10 findings)

Advisor description: detects indexes that have never been used and may be candidates for removal.
Remediation: https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index

| # | Index | Affected table (`public.`) |
|---|---|---|
| 1 | `storage_tombstones_owner_idx` | `storage_tombstones` |
| 2 | `ocade_permits_session_policy` | `ocade_generation_permits` |
| 3 | `profiles_email_trgm_idx` | `profiles` |
| 4 | `browser_grants_device_idx` | `browser_grants` |
| 5 | `profiles_display_name_trgm_idx` | `profiles` |
| 6 | `browser_grants_approved_by_grant_id_fkey_2592834e76_idx` | `browser_grants` |
| 7 | `devices_user_created_idx` | `devices` |
| 8 | `ocade_service_control_events_recent` | `ocade_service_control_events` |
| 9 | `jarvis_devices_pending_source_idx` | `jarvis_devices` |
| 10 | `ocade_service_controls_changed_by_idx` | `ocade_service_controls` |

Advisor remediation: drop indexes that are confirmed unneeded. Low row counts on several of these tables mean "unused" may only reflect low traffic; verify against real query patterns before dropping. Index 6 and index 2 in the list above may be needed to support foreign keys or policies. Check before removal.

## Not run

- `execute_sql`: not used. The advisors and table list were sufficient for this report.
- `health` advisor type: not requested.
