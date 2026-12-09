# SECURITY DEFINER review: public functions executable by `authenticated`

Date: 2026-12-09
Project: sazhgaisyhkdbrooycdv (read-only review, catalog reads and SELECT only)
Scope: every function in schema `public` with `prosecdef = true` and `EXECUTE` granted to `authenticated` (41 functions).

## Method

- Listed the functions with `has_function_privilege('authenticated', oid, 'EXECUTE')`.
- Read each definition with `pg_get_functiondef`.
- Read the helpers the bodies call (`private.ocade_staff_has`, `private.ocade_staff_require`, `private.ocade_owner_require`, `private.ocade_staff_may_act_on`, `private.ocade_staff_role_of`, `public.ocade_require_recent_strong_auth`, `public.ocade_active_entitlement_grant`). Each gate was checked against what the helper actually enforces.
- Checked grants: `anon` has EXECUTE on 0 public SECURITY DEFINER functions. `authenticated` has no EXECUTE on `private.ocade_staff_role_of(uuid)`, so that helper, which takes an arbitrary user id with no caller check, is not reachable from the API.

Categories:

- **gated**: a permission, owner or role check, or a verified second factor, runs before any action on data that may belong to another user.
- **scoped**: the function only reads or writes rows keyed to `auth.uid()` (or to the caller's own session). It takes no other user's id, or ignores one.
- **UNGATED**: no check, and it reads or writes another user's data.

## Results

| Category | Count |
|---|---|
| gated | 24 |
| scoped | 17 |
| UNGATED | 0 |

**UNGATED functions: none.** No function in this set is high priority on this basis.

## Per-function table

"User id trusted?" means a user id passed in by the caller is used to act on another account without being checked against the caller.

| # | Function | Category | Caller check | User id param trusted? | Writes |
|---|---|---|---|---|---|
| 1 | `has_role(_user_id uuid, _role app_role)` | scoped | Returns false unless `_user_id = auth.uid()` | No: compared to `auth.uid()` | no |
| 2 | `ocade_admin_remove_device(device, remove_reason)` | gated | `ocade_staff_has('devices.manage')`, aal2, recent strong auth | n/a (device id; owner read from row) | yes |
| 3 | `ocade_case_close(p_case, p_reason)` | gated | `ocade_staff_require('cases.manage')` | n/a | yes |
| 4 | `ocade_case_messages(p_case, p_conversation)` | gated | `ocade_staff_can('cases.read')`; case must be open and unexpired; conversation must belong to the case customer | No: customer derived server-side from the case | audit row; reads other user's messages (capped at 500) |
| 5 | `ocade_case_open(p_customer, p_reason, p_hours)` | gated | `ocade_staff_require('cases.manage')`; self-case refused | Yes, but gated | yes |
| 6 | `ocade_factor_added_since_sign_in(p_unverified_too)` | scoped | Session of `auth.uid()` only | No | no |
| 7 | `ocade_grant_entitlement(target_user, ...)` | gated | `grants.manage`, aal2, recent strong auth; self-grant refused | Yes, but gated | yes |
| 8 | `ocade_grant_unlimited(p_user, p_until, p_reason)` | gated | `ocade_owner_require`; self, owner and unconfirmed accounts refused | Yes, but gated | yes |
| 9 | `ocade_mark_all_notifications_read()` | scoped | `user_id = auth.uid()` | No | yes (own rows) |
| 10 | `ocade_mark_notification_read(p_notification_id)` | scoped | `user_id = auth.uid()` | No | yes (own row) |
| 11 | `ocade_my_computers()` | scoped | `auth.uid()` null check; rows for `u` | No | no |
| 12 | `ocade_my_entitlement_grant()` | scoped | Passes `auth.uid()` to helper | No | no |
| 13 | `ocade_my_staff()` | scoped | `user_id = auth.uid()` | No | no |
| 14 | `ocade_my_usage()` | scoped | `auth.uid()` null check | No | no |
| 15 | `ocade_owner_staff_limits()` | gated | Caller must hold an owner row | n/a | no; reads staff emails and limits |
| 16 | `ocade_push_subscribe(p_endpoint, p_p256dh, p_auth)` | scoped | Requires `auth.uid()` and a session; user from `auth.uid()` | No, but see note A | yes |
| 17 | `ocade_push_unsubscribe(p_endpoint)` | scoped | `user_id = auth.uid()` | No | yes (own rows) |
| 18 | `ocade_read_service_controls()` | gated | `execution.manage` or `health.read` | n/a | no |
| 19 | `ocade_revoke_entitlement(grant_id, revoke_reason)` | gated | `grants.manage`, aal2, recent strong auth | n/a | yes |
| 20 | `ocade_revoke_my_computer(p_device)` | scoped | `user_id = u` | No | yes (own row) |
| 21 | `ocade_revoke_unlimited(p_user, p_reason)` | gated | `ocade_owner_require` | Yes, but gated | yes |
| 22 | `ocade_save_notification_preferences(...)` | scoped | Row keyed to `auth.uid()`; null refused | No | yes (own row) |
| 23 | `ocade_session_meets_second_factor()` | scoped | Reads the caller's own factors | No | no |
| 24 | `ocade_set_service_control(control_key, pause, change_reason)` | gated | `execution.manage`, aal2, recent strong auth | n/a | yes |
| 25 | `ocade_set_staff_usage_limits(target_user, ...)` | gated | Caller must hold an owner row (see note B) | Yes, but gated | yes; no audit row |
| 26 | `ocade_staff_adjust_usage(p_user, ...)` | gated | `ocade_staff_require('usage.manage')` plus `ocade_staff_may_act_on` | Yes, but gated | yes |
| 27 | `ocade_staff_begin_account_deletion(p_user, p_email, p_reason)` | gated | `accounts.delete`, `may_act_on`; email must match | Yes, but gated | yes |
| 28 | `ocade_staff_can(p_permission)` | scoped | Caller's own permission and role | No | no |
| 29 | `ocade_staff_end_all_sessions(p_reason)` | gated | `ocade_staff_require('staff.manage')` | n/a | yes |
| 30 | `ocade_staff_end_customer_sessions(p_user, p_reason)` | gated | `sessions.manage`; owner and staff hierarchy | Yes, but gated | yes |
| 31 | `ocade_staff_grant(p_email, p_role, p_reason)` | gated | `staff.manage`; hierarchy; cannot grant more than the caller holds | Yes, but gated | yes |
| 32 | `ocade_staff_reset_second_factor(p_user, p_reason)` | gated | `sessions.manage`; not self; hierarchy | Yes, but gated | yes |
| 33 | `ocade_staff_revoke(p_user, p_reason)` | gated | `staff.manage`; owner rules | Yes, but gated | yes |
| 34 | `ocade_staff_role_defaults()` | gated | `ocade_staff_can('staff.manage')`; returns no rows otherwise | n/a | no |
| 35 | `ocade_staff_set_permissions(p_user, ...)` | gated | `staff.manage`; owner rules; not self; cannot grant more than held | Yes, but gated | yes |
| 36 | `ocade_staff_suspend_account(p_user, p_suspend, p_reason)` | gated | `accounts.manage`, `may_act_on` | Yes, but gated | yes |
| 37 | `ocade_staff_transfer_ownership(p_to, p_reason, p_stay_owner)` | gated | `staff.manage`; caller must be primary owner; target must be backup owner | Yes, but gated | yes |
| 38 | `ocade_staff_withdraw_invite(p_invite, p_reason)` | gated | `staff.manage` | n/a | yes |
| 39 | `ocade_two_step_set_up_in_this_sign_in()` | scoped | Caller's own session and factors | No | no |
| 40 | `register_browser_device_for_current_user(...)` | scoped | `_uid = auth.uid()`; null refused | No | yes (own rows) |
| 41 | `revoke_device_for_current_user(_device_id)` | scoped | `user_id = _uid` | No | yes (own rows) |

## Notes (not UNGATED; hardening suggestions)

A. `ocade_push_subscribe` (16): `ON CONFLICT (endpoint) DO UPDATE` reassigns `user_id` on an existing endpoint row when the supplied `p256dh` and `auth` match the stored values. A caller who already holds another user's endpoint and both keys can move that subscription to their own account. The keys are browser-held secrets, so the practical risk is low. Suggested fix: refuse the update when the existing row belongs to a different user.

B. `ocade_set_staff_usage_limits` (25) is the only gated function that writes without aal2 or recent strong auth. Its owner check reads `ocade_staff` directly, so it also skips the caller-session-live and factor-added checks that `ocade_staff_has` applies. It writes no `ocade_admin_actions` row, so changes to other users' limits leave no audit trail. `ocade_owner_staff_limits` (15) is read-only and has the same owner-only gate. Suggested fix: add the second-factor check and an audit insert to the write path.

C. `has_role` (1): with `auth.uid()` null it evaluates for any `_user_id`. `anon` has no EXECUTE on it (verified), and for `authenticated` the caller is always non-null, so there is no exposure today.

E. Hierarchy gaps: `ocade_case_open` (5), `ocade_admin_remove_device` (2) and `ocade_grant_entitlement` (7) take a target user but do not call `ocade_staff_may_act_on`, so an owner or colleague can be targeted. The sharpest case: a support member with `cases.manage` and `cases.read` can open a case on an owner's account, then read that account's conversations through `ocade_case_messages` (4). These stay gated, so the counts are unchanged. Suggested fix: call `ocade_staff_may_act_on` in each.

D. `private.ocade_staff_role_of(uuid)` is SECURITY DEFINER with no caller check. It is not exposed: `authenticated` has no EXECUTE (verified). Keep it that way.

## Verification queries (all SELECT or catalog reads)

- Function list: `pg_proc` joined to `pg_namespace`, filtered by `prosecdef` and `has_function_privilege('authenticated', oid, 'EXECUTE')`. Returned 41 rows.
- Definitions: `pg_get_functiondef(oid)` for each of the 41, plus the helpers listed above.
- Grants: `has_schema_privilege` and `has_function_privilege` for `anon` and `authenticated` on the helpers and on `has_role`. `anon` EXECUTE count on public SECURITY DEFINER functions = 0.
