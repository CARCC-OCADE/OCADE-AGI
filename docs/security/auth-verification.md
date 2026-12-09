# Auth verification: production Supabase project sazhgaisyhkdbrooycdv (free plan)

Read-only review, 2026-12-09. Branch `verify/auth-prod-sazhgais`, based on `claude/cool-carson-2yhcaz`.

- Supabase writes: none. No DDL, no config changes. Every SQL statement was a `SELECT`.
- No email addresses, user ids, or key values are recorded here. Counts only.
- Code changes: none. No defect in `apps/site/src/auth/**` required a fix. The account-deletion gap lives in `apps/site/src/pages/Account.tsx`, which is outside the allowed write scope.
- The Supabase Management API is not reachable from this session. Live auth settings were not readable through the MCP tools (`get_project` and `get_publishable_keys` do not expose them).

## Live data (SQL counts)

| Query | Result |
|---|---|
| `auth.identities` by provider | email: 1, google: 4 |
| Users total / unconfirmed (`email_confirmed_at` null) / anonymous / soft-deleted | 6 / 0 / 0 / 0 |
| Users with an identity / users with no identity row | 5 / 1 |
| Users with any provider other than email or google | 0 |
| `auth.sessions`: total / created more than 30 days ago | 22 / 22 |
| Sessions created in the last 30 days / sessions with `not_after` null | 0 / 22 |
| `auth.refresh_tokens`: total / older than 30 days / not revoked | 132 / 131 / 22 |
| Users with `last_sign_in_at` in the last 30 days | 0 |
| Live functions (`list_edge_functions`) | `ocade-intelligence`, `ocade-provider-keys` and their `-verification` twins. No `ocade-account-delete`. |
| Session RPCs in `public` (`pg_proc`) | `ocade_list_account_sessions`, `ocade_revoke_account_session`, `ocade_revoke_other_account_sessions`, `ocade_session_is_live` all present. Migrations `20260902172411` and `20260902172744` are applied. |

## Requirement table

Status key: VERIFIED, FIXED, UNVERIFIED (reason given), BLOCKED (reason given).

| # | Requirement | Evidence | Status |
|---|---|---|---|
| 1 | Google sign-in is offered | `apps/site/src/pages/SignIn.tsx:32-41` calls `signInWithOAuth({ provider: "google" })`. Live: 4 google identities. | VERIFIED |
| 2 | Email sign-in (magic link) is offered | `SignIn.tsx:43-62` calls `signInWithOtp`. Live: 1 email identity. | VERIFIED |
| 3 | No provider other than Google and email is offered in the UI | `grep signInWith apps/site/src` returns only the two calls above. No other provider button. | VERIFIED |
| 4 | No user has only unsupported or anonymous providers | Live: 0 users with another provider, 0 anonymous. | VERIFIED |
| 5 | Email confirmation is required | Live: 0 of 6 users unconfirmed. The autoconfirm and signup settings were not readable, so the requirement itself is not verified. | UNVERIFIED (auth settings not exposed by MCP) |
| 6 | Logout revokes the server session | `apps/site/src/pages/Account.tsx:23` calls `signOut()`. The default scope is `'global'` (`@supabase/auth-js` 2.119.2, `dist/module/GoTrueClient.js:3439`). Residual: `Account.tsx:24` falls back to `scope: "local"` if the global call errors. In that case the server session stays alive. | VERIFIED, with residual (fallback path) |
| 7 | Session list uses the account-session RPCs | No caller in `apps/site`, `supabase/functions`, or `ocade-*` code. The RPCs are referenced only in migrations, `supabase/security-review/functions.sql`, and the pending delete contract. The site has no session-management UI. | BLOCKED (no UI or function consumes the RPCs) |
| 8 | Revoke-one and revoke-others RPCs are owner-scoped | `supabase/migrations/20260902172411_account_session_authority.sql:60-62` and `:80-82` filter `user_id = p_user_id`. Live functions confirmed present. Not in the advisor's list of authenticated-executable definers, so `anon` and `authenticated` cannot call them. | VERIFIED (SQL source and live presence). Live grants were read from the advisor output only. |
| 9 | Account deletion path exists | `apps/site/src/pages/Account.tsx:35` invokes `ocade-account-delete`. The function is in `supabase/functions-pending/ocade-account-delete/` and README says "Not deployed". `list_edge_functions` shows it absent in production. A deletion request returns a function-not-found error, and the page shows "Account not deleted". | BLOCKED (function not deployed; deploying is out of scope) |
| 10 | Account deletion requires recent auth | The pending contract (README step 3) checks the JWT and the `DELETE` string only. No recent-auth step. The DB helper `ocade_require_recent_strong_auth` exists (migration `20260910003634`) but is not used by deletion. | BLOCKED (same root cause as row 9; the contract has no recent-auth step) |
| 11 | Staff account deletion requires recent auth | `supabase/security-review/functions.sql:1115-1140` (`ocade_staff_begin_account_deletion`) checks `accounts.delete` permission, `ocade_staff_may_act_on`, and the typed email. It does not call `ocade_require_recent_strong_auth`. `ocade_staff_can` requires `aal2` for non-primary-owner staff. The snapshot may be stale, and the live body was not read. | UNVERIFIED (snapshot shows no recent-auth call; live body not readable through MCP) |
| 12 | Edge functions verify the caller's token server-side | `verify_jwt: true` on all four live functions. `supabase/functions/ocade-provider-keys/index.ts:23` calls `auth.auth.getUser(token)`. | VERIFIED |
| 13 | Post-sign-in redirect stays same-origin | `apps/site/src/lib/safe-url.ts:14-18` (`safeReturnPath`) rejects non-path, `//`, and `/\` values. Used at `SignIn.tsx:14`. Covered by `safe-url.test.ts`. | VERIFIED |
| 14 | Redirect URLs are allow-listed to ocade.in | The client sends `window.location.origin` (`SignIn.tsx:37`, `:54`). The allow-list is Supabase Auth dashboard config. No `supabase/config.toml` in the repo and no live read. | UNVERIFIED (dashboard config not exposed) |
| 15 | Site URL is set to the production origin | Dashboard config. Not exposed by MCP. | UNVERIFIED (dashboard config not exposed) |
| 16 | Google OAuth client is configured | Client ID and secret live in the Supabase dashboard. Not exposed by MCP. | UNVERIFIED (dashboard config not exposed) |
| 17 | Email OTP template and SMTP sender | Dashboard config. Not exposed by MCP. | UNVERIFIED (dashboard config not exposed) |
| 18 | Session and refresh-token time-box | Live: 22 of 22 sessions have `not_after` null, so no absolute session expiry is recorded. The JWT and refresh expiry settings are dashboard config. | UNVERIFIED (config not exposed; data shows no absolute expiry) |
| 19 | A live browser sign-in completes end to end | Not exercised in this pass. | UNVERIFIED (no live browser run in this checklist) |
| 20 | Leaked-password protection | `get_advisors` (security) reports `auth_leaked_password_protection` disabled. Not available on the free plan. | BLOCKED (plan limit; residual risk, not claimed fixed) |

Totals (20 rows): VERIFIED 8 (rows 1, 2, 3, 4, 6, 8, 12, 13) · FIXED 0 · UNVERIFIED 8 (rows 5, 11, 14, 15, 16, 17, 18, 19) · BLOCKED 4 (rows 7, 9, 10, 20).

## Unverified items, with reasons

- Row 5: email-confirmation setting. Auth settings are not exposed by the MCP tools.
- Row 11: staff deletion recent-auth gate. The live function body was not read. Only the repo snapshot was.
- Rows 14 to 17: redirect allow-list, site URL, Google OAuth client, email OTP template. Dashboard config only.
- Row 18: session and refresh expiry. Dashboard config only. Data shows no absolute session expiry.
- Row 19: live browser sign-in. Not run in this checklist.

## Residual risks and observations (not fixed)

- Leaked-password protection is disabled and cannot be enabled on the free plan.
- 22 sessions, all older than 30 days, with `not_after` null and 22 unrevoked refresh tokens. No user has signed in within 30 days. Nothing in the app prunes or times them out.
- 1 of 6 auth users has no identity row. Cause not investigated.
- `Account.tsx:24` fallback to local-only sign-out can leave a server session alive if the global call fails.
- The advisor reports 41 `SECURITY DEFINER` functions executable by `authenticated`, including `ocade_staff_begin_account_deletion`. Outside this auth checklist. See `docs/security/supabase-rpc-review.md`.

## Fixes made

None. No defect was found in `apps/site/src/auth/**`. The account-deletion gap (rows 9 and 10) cannot be fixed inside the allowed scope and needs the edge function built and deployed. No test was added because no code changed.
