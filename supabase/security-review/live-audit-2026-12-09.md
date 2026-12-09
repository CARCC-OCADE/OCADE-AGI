# Live Supabase audit, read-only (2026-12-09)

Project: sazhgaisyhkdbrooycdv (production). Method: SELECT and catalog reads only via the Supabase `execute_sql` tool. No DDL, no writes, no migrations applied.

Inputs read from commit 89dec0cc (the worktree branch is at 9f6242b8, which has no `supabase/` tree, so inputs were read with `git show`/`git archive` from 89dec0cc):
- `supabase/migrations/MISSING_STATEMENTS.txt`
- `supabase/security-review/functions.sql` (63 SECURITY DEFINER headers)
- all `supabase/migrations/*.sql` (CREATE FUNCTION grep plus loose name search)

## Evidence query key

- **Q1** SECURITY DEFINER inventory: `pg_proc` joined to `pg_namespace` where `nspname='public' and prosecdef`, with `has_function_privilege('anon'|'authenticated', oid, 'EXECUTE')`, `proacl` PUBLIC EXECUTE via `aclexplode(coalesce(proacl, acldefault('f', proowner)))` where `grantee=0`, and `proconfig` (search_path).
- **Q2** Gating scan: per SECURITY DEFINER function, regex over `pg_get_functiondef` for `auth.uid()`, `private.ocade_(staff_require|owner_require|staff_may_act_on)`, `ocade_staff_can(`, `auth.jwt()`.
- **Q3** `pg_get_functiondef` for the 12 functions with no CREATE in any migration.
- **Q4** `supabase_migrations.schema_migrations where statements is null`.
- **Q5** Table grants (`information_schema.role_table_grants`) and `pg_policies` for staff, admin, grant, usage, notification and service-control tables.
- **Q6** Non-SECURITY-DEFINER callers of `private.*` (`regexp_matches(pg_get_functiondef(oid), 'private\.([a-z_0-9]+)')`), plus policy, view, default and trigger scan for `private.` references (empty).
- **Q7** Every `public` function executable by anon or PUBLIC (any SECURITY DEFINER status), with body.
- **Q8** Schema privileges: `has_schema_privilege` on `public` (CREATE) and `private` (USAGE).

## Headline counts

| Measure | Result |
|---|---|
| SECURITY DEFINER functions in `public` (live) | 63 (matches snapshot) |
| Executable by `anon` | 0 |
| Executable by `PUBLIC` | 0 |
| Executable by `authenticated` | 41 |
| Not executable by any end-user role | 22 |
| SECURITY DEFINER with no `search_path` set | 0 |
| SECURITY DEFINER with `search_path` = `public` or non-empty (not `''`) | 25 |
| Functions with no CREATE in any migration | 12 (11 named in brief, plus `rls_auto_enable`) |
| NULL-statement migration versions | 6 |
| Non-SECURITY-DEFINER `public` functions executable by anon or PUBLIC | 2 |
| Recommended revokes (proposed, NOT APPLIED) | 4 statements (3 private-helper grants, 1 PUBLIC/anon grant) |

## Section 1. The 6 NULL-statement migrations (Q4, Q3)

| Version | Name | Live object (evidence) | Status |
|---|---|---|---|
| 20261001095000 | a_factor_added_after_signing_in_needs_a_new_sign_in | `public.ocade_factor_added_since_sign_in(boolean)`, SECURITY DEFINER, STABLE, search_path `''`, authenticated=yes (Q3) | Object found live. Body compares `auth.sessions` and `auth.mfa_factors` against `auth.jwt()` session_id. No migration CREATE exists. |
| 20261001095200 | two_step_set_up_in_this_sign_in | `public.ocade_two_step_set_up_in_this_sign_in()`, SECURITY DEFINER, STABLE, search_path `''`, authenticated=yes (Q3) | Object found live. No migration CREATE exists. |
| 20261001096000 | staff_act_within_their_own_reach | Not confirmed. Name suggests `private.ocade_staff_may_act_on(uuid,text)` (SECURITY DEFINER, no anon/authenticated EXECUTE, Q1-like query on `private`). | Unverified inference. |
| 20261001096100 | a_profile_address_is_the_sign_in_address | Not confirmed. Name suggests `private.ocade_profile_follows_sign_in()` (SECURITY DEFINER, no anon/authenticated EXECUTE). | Unverified inference. |
| 20261002090000 | owner_customer_operations | Not confirmed. Candidates: `ocade_owner_staff_limits`, `ocade_set_staff_usage_limits`, `ocade_grant_unlimited`. | Unverified. |
| 20261003090000 | owner_and_staff_consoles_on_ocade_in | Not confirmed. Candidates: `ocade_staff_*`, `ocade_my_staff`. | Unverified. |

Only two of six versions could be tied to live objects, and that tie rests on name and body semantics. The other four need the original SQL from the production migration history.

Policy and grant state for tables these functions touch (Q5):

| Table | RLS | Policies | anon grants | authenticated grants |
|---|---|---|---|---|
| ocade_staff | on | 0 | none | none |
| ocade_staff_invites | on | 0 | none | none |
| ocade_admin_actions | on | 0 | none | none |
| ocade_unlimited_grants | on | 0 | none | none |
| ocade_usage_adjustments | on | 0 | none | none |
| ocade_service_controls, ocade_service_control_events | on | 0 | none | none |
| ocade_staff_usage_limits | on | 1 (own row SELECT) | none | SELECT |
| ocade_entitlement_grants | on | 1 (own row SELECT) | none | SELECT |
| ocade_commercial_usage | on | 1 (own row, or admin role via `has_role`) | none | SELECT |
| ocade_notifications | on | 1 (own row SELECT) | none | SELECT |
| ocade_push_subscriptions | on | 0 | none | none |

Staff tables are reachable only through SECURITY DEFINER functions. That is the intended pattern. No `anon` table grant exists on any `public` table.

## Section 2. The 12 functions with no CREATE in any migration (Q3)

| Function | Live grant (anon / authenticated / PUBLIC) | Action | Notes |
|---|---|---|---|
| ocade_account_unlimited(uuid) | no / no / no | keep | SD, sql, reads `private.ocade_usage_unlimited`. Service only. |
| ocade_factor_added_since_sign_in(boolean) | no / yes / no | keep | `auth.uid()` and `auth.jwt()` session scoped. |
| ocade_grant_unlimited(uuid,timestamptz,text) | no / yes / no | keep | Inline `private.ocade_owner_require`, self-grant blocked. |
| ocade_push_subscribe(text,text,text) | no / yes / no | keep | `auth.uid()`, input validated. |
| ocade_push_unsubscribe(text) | no / yes / no | keep | Deletes only the caller's row. |
| ocade_revoke_unlimited(uuid,text) | no / yes / no | keep | Inline `private.ocade_owner_require`. |
| ocade_set_notification_delivery(uuid,text,text) | no / no / no | keep | Service only. |
| ocade_staff_adjust_usage(uuid,text,text,bigint,text) | no / yes / no | keep | `private.ocade_staff_require('usage.manage')` plus `may_act_on`. |
| ocade_staff_begin_account_deletion(uuid,text,text) | no / yes / no | keep | `private.ocade_staff_require('accounts.delete')`. |
| ocade_staff_suspend_account(uuid,boolean,text) | no / yes / no | keep | `private.ocade_staff_require('accounts.manage')`. |
| ocade_two_step_set_up_in_this_sign_in() | no / yes / no | keep | Session and factor timing via `auth.jwt()`. |
| rls_auto_enable() | no / no / no | keep | Platform event trigger. Its only repo reference is a `REVOKE ... FROM PUBLIC, anon, authenticated` in `20260824112355_live_supabase_security_hardening.sql`. |

Eleven of the twelve match the brief. `rls_auto_enable` is the twelfth; its only repo reference is a REVOKE, so it is a platform-created event trigger.

## Section 3. All 63 SECURITY DEFINER functions (Q1, Q2, Q3)

Grant state notation: anon / authenticated / PUBLIC. search_path is `proconfig`. "Gate" is the body check found by Q2, or the inline check read in Q3.

### 3a. End-user, auth.uid-scoped (12). Action: keep.

| Function | Live grant | search_path | Action | Evidence |
|---|---|---|---|---|
| ocade_my_computers() | no / yes / no | `""` | keep | Q1, Q2 uses_uid |
| ocade_my_entitlement_grant() | no / yes / no | public | keep | Q1, Q2 |
| ocade_my_staff() | no / yes / no | `""` | keep | Q1, Q2 |
| ocade_my_usage() | no / yes / no | `""` | keep | Q1, Q2 |
| ocade_mark_all_notifications_read() | no / yes / no | public | keep | Q1, Q2 |
| ocade_mark_notification_read(uuid) | no / yes / no | public | keep | Q1, Q2 |
| ocade_push_subscribe(text,text,text) | no / yes / no | `""` | keep | Q1, Q3 |
| ocade_push_unsubscribe(text) | no / yes / no | `""` | keep | Q1, Q3 |
| ocade_save_notification_preferences(boolean,jsonb,jsonb) | no / yes / no | public | keep | Q1, Q2 |
| ocade_revoke_my_computer(uuid) | no / yes / no | `""` | keep | Q1, Q3 (`user_id = auth.uid()`) |
| register_browser_device_for_current_user(text,device_kind,text,text,text) | no / yes / no | public | keep | Q1, Q2 |
| revoke_device_for_current_user(uuid) | no / yes / no | public | keep | Q1, Q2 |

### 3b. Session and RLS helpers (5). Action: keep.

| Function | Live grant | search_path | Action | Evidence |
|---|---|---|---|---|
| has_role(uuid,app_role) | no / yes / no | public | keep | Used in RLS policies. Migration `20260827144546_restore_has_role_authenticated_execute` restored this on purpose. |
| ocade_staff_can(text) | no / yes / no | `""` | keep | RLS and helper use. |
| ocade_factor_added_since_sign_in(boolean) | no / yes / no | `""` | keep | Q3 |
| ocade_two_step_set_up_in_this_sign_in() | no / yes / no | `""` | keep | Q3 |
| ocade_session_meets_second_factor() | no / yes / no | `""` | keep | Called by invoker `public.ocade_enforce_second_factor` (run as authenticated). |

### 3c. Staff or owner gated, checks inside the body (24). Action: keep.

| Function | Live grant | search_path | Gate (body) |
|---|---|---|---|
| ocade_admin_remove_device(uuid,text) | no / yes / no | public, private | `private.ocade_staff_has('devices.manage')` plus aal2 plus `ocade_require_recent_strong_auth` |
| ocade_case_close(uuid,text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_case_messages(uuid,uuid) | no / yes / no | `""` | `ocade_staff_can` (Q2) |
| ocade_case_open(uuid,text,integer) | no / yes / no | `""` | staff gate (Q2) |
| ocade_grant_entitlement(uuid,text,text,integer) | no / yes / no | public, private | `private.ocade_staff_has('grants.manage')` plus aal2 plus recent strong auth; no self-grant |
| ocade_grant_unlimited(uuid,timestamptz,text) | no / yes / no | `""` | `private.ocade_owner_require` (Q3) |
| ocade_revoke_entitlement(uuid,text) | no / yes / no | public, private | `private.ocade_staff_has('grants.manage')` plus aal2 |
| ocade_revoke_unlimited(uuid,text) | no / yes / no | `""` | `private.ocade_owner_require` (Q2, Q3) |
| ocade_set_service_control(text,boolean,text) | no / yes / no | public, private | `private.ocade_staff_has('execution.manage')` plus aal2 |
| ocade_read_service_controls() | no / yes / no | public, private | `private.ocade_staff_has('execution.manage' or 'health.read')` |
| ocade_set_staff_usage_limits(uuid,int,int,int,int,int) | no / yes / no | `""` | inline owner-role check (Q3) |
| ocade_owner_staff_limits() | no / yes / no | `""` | inline owner-role check, returns staff emails (Q3) |
| ocade_staff_adjust_usage(uuid,text,text,bigint,text) | no / yes / no | `""` | `private.ocade_staff_require('usage.manage')` plus `may_act_on` |
| ocade_staff_begin_account_deletion(uuid,text,text) | no / yes / no | `""` | `private.ocade_staff_require('accounts.delete')` |
| ocade_staff_end_all_sessions(text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_end_customer_sessions(uuid,text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_grant(text,text,text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_reset_second_factor(uuid,text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_revoke(uuid,text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_role_defaults() | no / yes / no | `""` | returns rows only when `ocade_staff_can('staff.manage')` (Q3) |
| ocade_staff_set_permissions(uuid,text[],text[],text) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_suspend_account(uuid,boolean,text) | no / yes / no | `""` | `private.ocade_staff_require('accounts.manage')` |
| ocade_staff_transfer_ownership(uuid,text,boolean) | no / yes / no | `""` | staff gate (Q2) |
| ocade_staff_withdraw_invite(uuid,text) | no / yes / no | `""` | staff gate (Q2) |

### 3d. Not executable by anon, authenticated or PUBLIC (22). Action: keep (no change).

Internal triggers, service-role-only helpers, and token or MFA backends: `enforce_device_cap`, `handle_new_user`, `ocade_account_unlimited`, `ocade_active_entitlement_grant`, `ocade_bootstrap_primary_owner`, `ocade_cleanup_provider_secret`, `ocade_consume_mfa_recovery_code`, `ocade_count_mfa_recovery_codes`, `ocade_delete_provider_key`, `ocade_list_account_sessions`, `ocade_provider_key_metadata`, `ocade_read_provider_key`, `ocade_record_notification`, `ocade_replace_mfa_recovery_codes`, `ocade_revoke_account_session`, `ocade_revoke_other_account_sessions`, `ocade_save_provider_key`, `ocade_session_has_verified_factor`, `ocade_session_is_live`, `ocade_set_notification_delivery`, `rls_auto_enable`, `tombstone_deleted_library_item`.

### 3e. search_path observations

- All 63 have a `search_path` set, so none is unset.
- 38 use `''` (safest).
- 25 use a non-empty path (`public`, `public, private`, `auth, public`, `public, pg_catalog`, `pg_catalog`). Risk is low because `anon` and `authenticated` have no CREATE on `public`. Recommend review, then `SET search_path = ''` where bodies are fully qualified. No SQL is proposed for this in this audit.

### 3f. The `private` schema (Q8, Q6)

- `authenticated` has USAGE on `private`. `anon` does not.
- Not exposed through PostgREST by default (only `public`), so the risk is hardening, not direct exposure.
- `private.ocade_caller_session_live()` (SECURITY DEFINER, authenticated=yes) is needed: invoker `public.ocade_enforce_second_factor()` runs as authenticated and calls it. Keep.
- `private.ocade_is_support_admin()` (SECURITY DEFINER, authenticated=yes) has no caller that runs as authenticated. Revoke proposed (low).
- `private.ocade_known_permissions()` and `private.ocade_role_permissions(text)` (non-SECURITY-DEFINER, authenticated=yes) are called only by SECURITY DEFINER `ocade_staff_role_defaults`, which runs as the owner. Revoke proposed (low).
- No RLS policy, view, column default or trigger references `private.*` (Q6, empty result).

## Section 4. Non-SECURITY-DEFINER public functions executable by anon or PUBLIC (Q7)

| Function | Live grant (anon / authenticated / PUBLIC) | Body summary | Action |
|---|---|---|---|
| public.ocade_delete_all_library_items() | yes / yes / yes (PUBLIC) | Invoker. Deletes `ocade_library_items` rows where `user_id = auth.uid()`, returns count. For anon, `auth.uid()` is null, so it deletes nothing. | **Revoke from PUBLIC and anon** (medium hygiene). authenticated keeps its explicit grant. ACL: `{=X/postgres,postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`. |
| public.ocade_enforce_second_factor() | yes / yes / no | Invoker, STABLE, returns void. Raises only when `current_user = 'authenticated'` and session or factor checks fail. For anon it is a no-op. | **Needs review** (low). Confirm whether a client calls it before sign-in. Not proposed for revoke. |

No other `public` function is executable by anon or PUBLIC. Every remaining non-SECURITY-DEFINER `public` function is service-role only.

## Section 5. Recommended actions and proposed revokes

Summary by action:

| Action | Count | Items |
|---|---|---|
| keep | 63 SD + 2 Q7 (keep, with review on one) | 41 authenticated-callable SD functions all gated or user-scoped; 22 not callable by end-user roles |
| revoke (proposed, NOT APPLIED) | 4 REVOKE statements | `public.ocade_delete_all_library_items()` from PUBLIC and anon; `private.ocade_is_support_admin()`, `private.ocade_known_permissions()`, `private.ocade_role_permissions(text)` from authenticated |
| needs review | 3 | `public.ocade_enforce_second_factor()` anon EXECUTE; 25 SD functions with non-empty search_path; 4 unverified NULL-statement migrations |

The revoke statements are in `supabase/security-review/proposed-revokes.sql`, marked NOT APPLIED.

No SECURITY DEFINER function is executable by `anon` or `PUBLIC`. No SECURITY DEFINER function is missing a `search_path`. The highest-risk gap is the PUBLIC EXECUTE on `ocade_delete_all_library_items()`.

## Caveats

- The live bodies of the 41 authenticated-callable SECURITY DEFINER functions were classified from the Q2 regex scan plus inline reads of 8 of them, not all 41 read in full. Gate attribution for the rest rests on the regex, and the body text was not reviewed one by one.
- The snapshot `functions.sql` (commit 89dec0cc) was not diffed body-by-body against live. Live was used as authoritative for grants and search_path.
- The four unverified NULL-statement versions need the original production SQL.
- Two Q6 attempts failed with an `array_agg` error (a set-returning aggregate in the wrong position). They were rerun as a plain `regexp_matches` query, which succeeded. No other query failed.
