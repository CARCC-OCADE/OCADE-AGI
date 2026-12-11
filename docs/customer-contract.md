# Live customer contract (reconstructed)

Status: read-only reconstruction from the deployed Cloudflare Workers `ocade-web`, `ocade-account`, `ocade-oauth-metadata`. Source base: commit aa0d3c40 (branch claude/cool-carson-2yhcaz). No Cloudflare resource was changed. Secrets and customer data are not in this document. The status lines in section 9 describe only the source on branch `claude/cool-carson-2yhcaz` at `7d244144` plus the docs commit that adds them. Nothing in section 9 is deployed, and the live workers in sections 1-8 are unchanged.

Evidence keys: **B** = line in the saved `ocade-web` bundle (4.37 MB, 113,846 lines), **A** = line in the saved `ocade-account` bundle. Line numbers are for the saved file only. Bundle text is not reproduced.

Method notes:
- `ocade-web` is a single TanStack Start SSR worker (`_ssr/*`, `_chunks/*`, `_libs/*`, `_runtime.mjs`, `index.mjs`, 144 parts). Client code is in the static `ASSETS` binding and is not in this bundle. So "client-side" below means the browser code shipped inside the SSR bundle; server-only code paths are the `*.functions-*`, `*.server-*` and `_chunks/*.server` parts plus the `createFileRoute(...).server.handlers`.
- `ocade-account` (222 KB, 7 lines) serves the account/usage page and includes a copy of supabase-js.
- `ocade-oauth-metadata` (single JSON endpoint).
- Routes were read per zone (`GET /zones?name=ocade.in`, then `GET /zones/{id}/workers/routes`); custom domains per account (`GET /accounts/{id}/workers/domains`, empty). Worker bindings came from the settings endpoint (names only). A first attempt at the account-level routes endpoint returned 404 and was discarded.

## 1. Routes

Zone routes (verified via API): `ocade.in/*` and `www.ocade.in/*` go to `ocade-web`; `ocade.in/oauth/client-metadata.json` goes to `ocade-oauth-metadata`; `ocade.in/account/*` goes to `ocade-account`. No custom-domain bindings. `ocade.in/account/*` takes precedence over the site's `/account` SPA route for paths under `/account/`; whether bare `/account` also matches is not confirmed.

Public = no session needed. "SSR" = server-rendered in the worker; "SPA" = `ssr: false` client-only.

| Path | Kind | Auth gate | Notes | Evidence |
|---|---|---|---|---|
| `/` | SSR/SPA | public | index | B47624, B48384 |
| `/about` | SSR/SPA | public | | B47718, B48393 |
| `/help` | SSR/SPA | public | | B47752, B48398 |
| `/ocade-jarvis` | SSR/SPA | public | JARVIS product page; `?voice=1` text mentioned | B47767, B48403 |
| `/pricing` | SSR/SPA | public | | B47790, B48408 |
| `/privacy` | SSR/SPA | public | | B47810, B48413 |
| `/terms` | SSR/SPA | public | | B47887, B48433 |
| `/reset-password` | SPA | session from recovery link | calls `updateUser({password})` (B48661); no `resetPasswordForEmail` call in bundle | B47818, B48418 |
| `/auth/` | SPA | public | sign-in page: Google button + email code form | B47801-area, B48090, B48453; B6300-6365 |
| `/auth/callback` | SPA | public | PKCE: reads `code`, `next`, `error`; `exchangeCodeForSession`; `onAuthStateChange`; poll | B48140, B48458; B1058-1130 |
| `/auth/verify` | SPA | public | 6-digit email code entry: `verifyOtp({type:'email'})`, resend via `signInWithOtp` | B48187, B48468; B75240-75345 |
| `/auth/challenge` | SPA | session (AAL1->AAL2) | second-factor challenge, `?next=` | B48173, B48463; B77576 |
| `/_authenticated` | layout, SPA | `beforeLoad` `getUser()`; redirect to `/auth?next=` | `noindex` | B47648 |
| `/_authenticated/library` | SPA | authenticated | library list; server fns and storage bucket `library` | B47961, B48443 |
| `/_authenticated/admin` | SPA | `requireStaff()` | staff console, `noindex`; second factor required for most staff | B47923, B48438 |
| `/agent/$file` | server GET | public | serves object from R2 binding `OCADE_MODELS` (key from `agentFileKey`); 404 if key invalid, 503 if no binding | B47995, B48448; B109078 |
| `/robots.txt` | server GET | public | `Disallow:` /api/, /auth, /home, /settings, /share; sitemap link | B47833, B48423 |
| `/sitemap.xml` | server GET | public | `PUBLIC_PATHS` list (B47867) | B47879, B48428 |
| `/api/jarvis/enroll` | server POST (GET=405) | device signature | device announces its key; nothing granted until a signed-in person approves | B48267, B48482; B48257-48266 |
| `/api/jarvis/device` | server POST (GET=405) | device signature | results, next actions, key rotation | B48242, B48477 |
| `/api/jarvis/continue` | server POST (GET=405) | device signature | body `{taskId: uuid}`; calls `carryOn` | B48208, B48472; B48216-48240 |
| `/api/offline/bytes/$release` | server GET | signed URL (`e`, `s` query) | release id must match `ocr-[0-9a-f]{16}`; 403 on bad signature | B48334, B48487 |
| `/_serverFn/<id>` | server RPC | per-function (section 3) | header `x-tsr-serverfn: true`; base `SERVER_FN_BASE` | B38928, B38074 |
| `https://ocade.in/oauth/client-metadata.json` | worker `ocade-oauth-metadata` | public GET/HEAD | OAuth client metadata (`client_id` is this URL); native redirect URIs on 127.0.0.1/localhost ports 27890-27894; `Cache-Control: public, max-age=300` | oauth-metadata worker |
| `ocade.in/account/*` | worker `ocade-account` (zone route, verified) | public GET/HEAD | responds only when request origin is `https://ocade.in`. Handled branches: `/account/usage` (HTML), `/account/config` (JSON `{url, publishableKey}`, 503 if config invalid), `/account/client-<hash>.js`, `/account/styles-<hash>.css`. No explicit branch confirmed for other paths under `/account/*`. Other methods 405 | A2655-2920 |

## 2. RPC table (Supabase `rpc(...)` calls in the live bundle)

Count: 61 distinct RPC names. Client column: **browser-direct** = called from browser code with the browser Supabase client (signed-in user JWT); **server, user JWT** = server function using `context.supabase`, a per-request client built from the caller's bearer token; **server, service role** = `supabaseAdmin` (bypasses RLS, server only); **module client (unclassified)** = module-level client whose context was not determined from the bundle. For user JWT rows the database function is expected to check `auth.uid()` / staff permission itself; this was not verified against migrations.

| RPC | Caller module (bundle part) | Client (browser-direct / server user JWT / server service role) | Auth required (evidence) | Bundle lines |
|---|---|---|---|---|
| `ocade_staff_can` | access.functions, staff.functions | module client (unclassified); server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 980 +5 |
| `ocade_allocate_offline_usage` | offline-usage.functions | server, service role | service role; the caller's server-fn middleware is the gate | 5710 |
| `ocade_read_offline_usage` | offline-usage.functions, usage.functions | server, service role | service role; the caller's server-fn middleware is the gate | 5732 +3 |
| `ocade_activate_offline_usage_lease` | offline-usage.functions | server, service role | service role; the caller's server-fn middleware is the gate | 5752 |
| `ocade_cancel_unsigned_offline_usage` | offline-usage.functions | server, service role | service role; the caller's server-fn middleware is the gate | 5761 |
| `ocade_reconcile_offline_usage` | offline-usage.functions | server, service role | service role; the caller's server-fn middleware is the gate | 5798 |
| `ocade_return_offline_usage` | offline-usage.functions | server, service role | service role; the caller's server-fn middleware is the gate | 5836 |
| `ocade_delete_messages_from` | ocade.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 24774 |
| `ocade_count_mfa_recovery_codes` | recovery.functions | server, service role | service role; the caller's server-fn middleware is the gate | 24978 |
| `ocade_replace_mfa_recovery_codes` | recovery.functions | server, service role | service role; the caller's server-fn middleware is the gate | 24997 |
| `ocade_consume_mfa_recovery_code` | recovery.functions | server, service role | service role; the caller's server-fn middleware is the gate | 25036 |
| `ocade_revoke_other_account_sessions` | account.functions, recovery.functions, sessions.functions | server, service role | service role; the caller's server-fn middleware is the gate | 25068 +2 |
| `register_browser_device_for_current_user` | router | browser-direct | user JWT via browser client; database function must check auth.uid()/staff rights | 43971 |
| `ocade_push_subscribe` | router | browser-direct | user JWT via browser client; database function must check auth.uid()/staff rights | 44436 |
| `ocade_push_unsubscribe` | router | browser-direct | user JWT via browser client; database function must check auth.uid()/staff rights | 44451 |
| `ocade_save_notification_preferences` | router | browser-direct | user JWT via browser client; database function must check auth.uid()/staff rights | 46389 |
| `ocade_mark_all_notifications_read` | router | browser-direct | user JWT via browser client; database function must check auth.uid()/staff rights | 46460 |
| `revoke_device_for_current_user` | router | browser-direct | user JWT via browser client; database function must check auth.uid()/staff rights | 46671 |
| `ocade_session_meets_second_factor` | session | module client (unclassified) | user JWT; database function must check auth.uid()/staff rights | 52451 |
| `ocade_factor_added_since_sign_in` | assurance, staff.functions | module client (unclassified); server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 67411 +1 |
| `ocade_two_step_set_up_in_this_sign_in` | assurance | module client (unclassified) | user JWT; database function must check auth.uid()/staff rights | 67413 |
| `ocade_list_account_sessions` | sessions.functions, staff.functions | server, service role | service role; the caller's server-fn middleware is the gate | 67866 +1 |
| `ocade_revoke_account_session` | sessions.functions | server, service role | service role; the caller's server-fn middleware is the gate | 67898 |
| `ocade_session_is_live` | sessions.functions | server, service role | service role; the caller's server-fn middleware is the gate | 71720 |
| `ocade_my_staff` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72413 |
| `ocade_staff_role_defaults` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72433 |
| `ocade_staff_grant` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72476 |
| `ocade_staff_set_permissions` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72495 |
| `ocade_staff_revoke` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72513 |
| `ocade_staff_withdraw_invite` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72529 |
| `ocade_staff_transfer_ownership` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72546 |
| `ocade_grant_unlimited` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72564 |
| `ocade_revoke_unlimited` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72581 |
| `ocade_staff_end_all_sessions` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72594 |
| `ocade_read_commercial_usage` | staff.functions, supabase | server, service role | service role; the caller's server-fn middleware is the gate | 72624 +1 |
| `ocade_staff_end_customer_sessions` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72677 |
| `ocade_staff_reset_second_factor` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72693 |
| `ocade_staff_adjust_usage` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72733 |
| `ocade_staff_suspend_account` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72753 |
| `ocade_staff_begin_account_deletion` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72772 |
| `ocade_case_open` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72807 |
| `ocade_case_conversations` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72831 |
| `ocade_case_close` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72847 |
| `ocade_case_messages` | staff.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 72901 |
| `ocade_record_notification` | send.server, send.server.mjs | server, service role | service role; the caller's server-fn middleware is the gate | 75159 +1 |
| `ocade_set_notification_delivery` | send.server, send.server.mjs | server, service role | service role; the caller's server-fn middleware is the gate | 75176 +1 |
| `ocade_delete_all_library_items` | library.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 78852 |
| `ocade_grant_entitlement` | access.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 82349 |
| `ocade_revoke_entitlement` | access.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 82368 |
| `ocade_read_service_controls` | access.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 82411 |
| `ocade_set_service_control` | access.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 82433 |
| `ocade_admin_remove_device` | access.functions | server, user JWT (per-request client) | user JWT; database function must check auth.uid()/staff rights | 82470 |
| `ocade_active_entitlement_grant` | entitlement | server, service role | service role; the caller's server-fn middleware is the gate | 84690 |
| `ocade_account_unlimited` | entitlement | server, service role | service role; the caller's server-fn middleware is the gate | 84712 |
| `jarvis_purge_expired_activity` | jarvis.functions | module client (unclassified) | user JWT; database function must check auth.uid()/staff rights | 109200 |
| `ocade_consume_commercial_work` | supabase | server, service role | service role; the caller's server-fn middleware is the gate | 110720 |
| `ocade_release_commercial_work` | supabase | server, service role | service role; the caller's server-fn middleware is the gate | 110732 |
| `ocade_acquire_generation_permit` | supabase | server, service role | service role; the caller's server-fn middleware is the gate | 110741 |
| `ocade_finalize_generation_permit` | supabase | server, service role | service role; the caller's server-fn middleware is the gate | 110763 |
| `ocade_release_generation_permit` | supabase | server, service role | service role; the caller's server-fn middleware is the gate | 110775 |
| `ocade_expire_commercial_permits` | supabase | server, service role | service role; the caller's server-fn middleware is the gate | 110784 |

Names called by the live bundle with **no `create function` (case-insensitive) in `supabase/migrations/` or `supabase/migrations-pending/`** (12): `ocade_account_unlimited` (named in a pending migration, not defined), `ocade_case_conversations`, `ocade_factor_added_since_sign_in`, `ocade_grant_unlimited`, `ocade_push_subscribe`, `ocade_push_unsubscribe`, `ocade_revoke_unlimited`, `ocade_set_notification_delivery`, `ocade_staff_adjust_usage`, `ocade_staff_begin_account_deletion`, `ocade_staff_suspend_account`, `ocade_two_step_set_up_in_this_sign_in`. They may be defined outside this repository. (`ocade_mark_all_notifications_read` and `jarvis_purge_expired_activity` are defined in migrations.)

RPCs used by the account worker (A-bundle): `ocade_my_usage` (user JWT, `Pe.rpc("ocade_my_usage")`). Defined in `supabase/migrations`.

## 3. Server functions (TanStack `createServerFn`)

84 unique functions. Full table: `docs/customer-contract/server-functions.md`. Middleware summary:
- `requireSession` (bearer JWT, session not ended, no factor pending)
- `requireAssurance(HIGH_RISK)` = `aal2` plus a recent-proof check (`ocade_factor_added_since_sign_in`); `issueRecoveryCodes` uses `{firstSetup: true}`
- `requireSupabaseAuth` only: `redeemRecoveryCode` (B25017)
- none: `readAgentRelease` only (B54453, B67708). `readOfflineRelease` requires `requireSession` (B1289, B27315)

Admin/staff server functions (`requireStaff` plus RPC `ocade_staff_*`) are under `staff.functions-*` (B72412-72961) and `router-*` (B44096-44222 client stubs).

## 4. Edge functions (Supabase `functions/v1/...`)

| Function | Called by | Method / body | Headers sent | Repo status | Evidence |
|---|---|---|---|---|---|
| `ocade-intelligence` | ocade-web browser (online intelligence, streaming) | POST JSON | `Authorization: Bearer <user access token>`, `apikey: <publishable key>`, `Content-Type: application/json` | present: `supabase/functions/ocade-intelligence` (POST only; `Origin` must be in `OCADE_ALLOWED_ORIGINS`; body cap 2048 bytes in provider-keys copy, `MAX_BODY_BYTES` in intelligence copy) | B112624 |
| `ocade-intelligence-service` | ocade-web server (background model), `apikey: <secret key>`, `x-ocade-user: <user id>`, `Accept: text/event-stream` | POST JSON | as shown | **absent** from `supabase/functions/` and `functions-pending/` | B82524 |
| `ocade-provider-keys` | ocade-account worker (GET status, POST, DELETE); apps/site `Settings.tsx` (POST) | GET; POST body `{key}` (must match `^[A-Za-z0-9_-]{20,256}$`, no provider field); DELETE. apps/site sends `{provider, apiKey}` (mismatch, gap 4) | user JWT via supabase-js `functions.invoke` | present: `supabase/functions/ocade-provider-keys`. Requires `Origin: https://ocade.in` (403 otherwise); CORS allow-origin hard-coded to `https://ocade.in` | A inline `gr()`, `Ns()`; repo handler.ts L14, L21, L40 |
| `ocade-account-delete` | apps/site `Account.tsx` only | POST `{confirmation:"DELETE"}` | user JWT | **pending only** (`supabase/functions-pending/ocade-account-delete/README.md`). Live app does NOT call it; it uses server fn `deleteMyAccount` (B46931, requires aal2) | `apps/site/src/lib/contracts.ts` |
| `ocade-device-pair` | apps/site `ConnectComputer.tsx` (POST `{code}` only) and companion `apps/companion/companion/pairing.py` (also sends `device_name`, `platform`) | POST `{code}`; backend requires `device_name` and `platform` (protocol-crosscheck #3) | user JWT | **pending only**. Live app does NOT call it; pairing is `/api/jarvis/enroll` + `approveJarvisDevice` | `apps/site/src/lib/contracts.ts` |
| `ocade-companion-model`, `ocade-device-tasks` | none in live bundle | | | pending only | repo `supabase/functions-pending/` |

Supabase JS also calls the Supabase platform endpoints (`/auth/v1`, `/rest/v1`, `/realtime/v1`, `/storage/v1`) from the browser and server; those are not custom functions.

## 5. Cookies, headers, storage keys

Cookies: no first-party cookie names are set or read by app code in the bundle. Auth persistence uses the supabase-js default storage key `sb-<project-ref>-auth-token` (B657; the project ref is redacted here) in browser storage. Server-side clients set `persistSession:false` and `storage: undefined`. The TanStack router merges `set-cookie` values from server functions (B36598-36710) but no app cookie names were found.

Request headers read or set by app code (names only): `authorization` (bearer), `apikey`, `x-tsr-serverfn`, `x-ocade-user` (service-to-service, B52653), device signing headers `x-ocade-device`, `x-ocade-protocol`, `x-ocade-timestamp`, `x-ocade-signature` (B112692-112695; ECDSA-P256-SHA256, prefix `OCADE-DEVICE-1`, skew 300 s), `cf-connecting-ip`, `cf-visitor`, `origin`, `referer`, `sec-fetch-site`, `prefer`, `accept-profile`, `content-profile`, `range`, `if` family (Supabase/PostgREST and storage).

Response headers set (`defaultSecurityHeaders`, B36014-36070; `appCsp`, B36005):
- `content-security-policy`: `default-src 'self'`; `base-uri 'self'`; `object-src 'none'`; `frame-ancestors 'none'`; `form-action 'self'`; `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:` + Cloudflare beacon; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `font-src 'self' data:`; `connect-src 'self' blob: https://cloudflareinsights.com <supabase origin> wss://<supabase host>`; `worker-src 'self' blob:`; `media-src 'self' blob: data:`; `upgrade-insecure-requests` (unless loopback backend)
- `strict-transport-security: max-age=31536000`
- `cross-origin-opener-policy: same-origin-allow-popups` (default); `same-origin` plus `cross-origin-embedder-policy: credentialless` on isolated paths (B35899-35903)
- `cross-origin-resource-policy: same-origin`; `origin-agent-cluster: ?1`
- `permissions-policy: camera=(self), microphone=(self), geolocation=(), payment=(self), usb=(), browsing-topics=()`
- Canonical redirect (308, path and query kept): `www.ocade.in` and `http://` redirect to `https://ocade.in` (comments B88290-88345)
- `/api/jarvis/*` and API JSON: `cache-control: no-store`
- `ocade-account` worker: `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, its own CSP (`default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' <supabase origin> wss://<supabase host>; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`), `Cache-Control: no-store` (A2655-2920)

## 6. Auth flows

1. **Google OAuth (sign-in page `/auth`):** `supabase.auth.signInWithOAuth({provider:'google', options:{redirectTo: <origin>/auth/callback}})` (B6309-6312). PKCE. The `next` target is remembered before redirect (`rememberNext`). Callback `/auth/callback` reads `code` or `error`, calls `exchangeCodeForSession` (B1105), then `getUser()`, navigates to `next` or `/`.
2. **Email code (`/auth` then `/auth/verify`):** `signInWithOtp({email})` (B6348) with client-side throttle (`otp_send`). Then `verifyOtp({email, token, type:'email'})` on `/auth/verify` (B75303-75330), with resend and throttle. No magic link in the live flow (apps/site sends a magic link instead; see gaps).
3. **Second factor (AAL2):** `/auth/challenge?next=...`. TOTP and WebAuthn are both present in the bundle (`mfa.listFactors`, `mfa.deleteFactor`). Server middleware `requireAssurance` (`aal2`, or `HIGH_RISK`) enforces a second factor on 25 high-risk server functions (B67291-67430; the 25 `requireAssurance` rows in `docs/customer-contract/server-functions.md`). The first-factor-set-up path (`firstSetup`) is allowed once. Recovery codes: `issueRecoveryCodes` (aal2, firstSetup), `redeemRecoveryCode` (JWT only), `readRecoveryCodes`.
4. **Password reset:** `/reset-password` calls `updateUser({password})` (B48661). A `PASSWORD_RECOVERY` event is handled. No `resetPasswordForEmail` call is in the bundle, so the email trigger is outside this worker (unverified).
5. **Sign-out:** `supabase.auth.signOut({scope:'local'})` (B76198, B83896).
6. **Server auth per request:** `requireSupabaseAuth` requires `Authorization: Bearer <JWT>` (three-part token), builds a per-request client with the publishable key, then `sessionStanding` (`ended` / `factor_required`).
7. **Session revocation:** `revokeAccountSession`, `revokeOtherAccountSessions` (aal2), and staff `endCustomerSessions` (RPCs listed in section 2).
8. **JARVIS device (non-user):** device generates an ECDSA P-256 key and calls `/api/jarvis/enroll`. It is inert until a signed-in person approves (`approveJarvisDevice`, aal2). Later calls are signed with `x-ocade-*` headers (skew 300 s).
9. **Service-to-service:** `ocade-intelligence-service` is called with the secret key in `apikey` and `x-ocade-user` (B82524; comment at B52653: "Meaningless without the boundary's server-key check").

## 7. Bindings (names only, no values)

Worker `ocade-web` (settings API):
- `ASSETS` (assets), `CF_VERSION_METADATA` (version_metadata)
- `OCADE_MODELS` (r2_bucket)
- secret_text: `OCADE_LAUNCH_READY`, `OCADE_LEASE_SIGNING_KEY_ID`, `OCADE_LEASE_SIGNING_NOT_BEFORE`, `OCADE_LEASE_SIGNING_PRIVATE_KEY`, `OCADE_LEASE_SIGNING_PUBLIC_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`
- Referenced in code but **not** bound in settings: `WEB_PUSH_PRIVATE_KEY`, `JARVIS_EXECUTION_DISABLED`, `SUPABASE_SECRET_KEY` (fallback name). Also build flags `TSS_SHELL`, `TSS_PRERENDERING`.
- Compatibility date 2026-08-24, observability set.

Worker `ocade-account` (settings API): `SUPABASE_PUBLISHABLE_KEY` (plain_text), `SUPABASE_URL` (plain_text). Compatibility date 2026-12-07.

Worker `ocade-oauth-metadata`: no bindings.

Edge function env (repo, not live settings): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OCADE_ALLOWED_ORIGINS`.

Zone route bindings: see section 1.

## 8. External hosts called at runtime

- Supabase project host (ref redacted) over https, and `wss` for realtime (CSP and client config). Published as `*.supabase.co` in bundle; project ref redacted.
- `cloudflareinsights.com` and `static.cloudflareinsights.com/beacon.min.js` (CSP script and connect, B36014, B36043).
- `cdn.jsdelivr.net` (wllama worker and wasm, `@wllama/wllama-compat@3.5.1`, B81567-81568).
- `huggingface.co` (model directory `HF_BASE`, B80893).
- `ocade.in` (canonical origin; `COMPANY_FACTS.siteOrigin`; B44484). `raw.githubusercontent.com` is the logo in the OAuth metadata.
- Not runtime (doc or comment strings only): `unpkg.com`, `github.com`, MDN, supabase.com docs, and other doc hosts appearing in the bundle.

## 9. Gap list: live bundle vs apps/site/src (parity)

Sources: `apps/site/src/App.tsx` (routes `/` (index), `/sign-in`, `/account`, `/connect`, `/task`, `/settings`, `*`), `pages/*`, `apps/site/src/lib/contracts.ts` (its own header says the contracts are unconfirmed assumptions), `apps/site/src/lib/supabase.ts`, `index.html`. Supabase definitions: `supabase/functions/`, `supabase/functions-pending/`, `supabase/migrations/`.

Blocking parity (B = blocks cutover; numbering is the order of the top-10 list in the report):
1. **B. Auth routes.** Live: `/auth`, `/auth/callback`, `/auth/verify`, `/auth/challenge`. Site: `/sign-in` only, no callback, verify, or challenge route. Google `redirectTo` must be allow-listed for the new paths.

   *Status (branch): partly closed.* `/auth`, `/auth/callback` and `/auth/verify` exist (`apps/site/src/App.tsx`); Google `redirectTo` is `/auth/callback` (`apps/site/src/pages/SignIn.tsx`). `/auth/challenge` is absent. Allow-list: `docs/user-actions.md` item 31.
2. **B. Email sign-in method.** Live: 6-digit code entered on `/auth/verify`, `verifyOtp({type:'email'})`. Site: `signInWithOtp` with `emailRedirectTo` (magic link), no verify route.

   *Status (branch): closed in site code.* `apps/site/src/pages/SignIn.tsx` calls `signInWithOtp({email})` with no redirect; `apps/site/src/pages/VerifyCode.tsx` calls `verifyOtp({type:'email'})` with a six-digit check. Whether the Supabase email template sends the token is not checkable from the repo: `docs/user-actions.md` item 31.
3. **B. Second factor.** Live: TOTP/WebAuthn enrolment, AAL2 challenge, recovery codes, and `requireAssurance` on 25 high-risk server functions. Site: no `mfa`, `totp`, or recovery-code code (grep of `apps/site/src` empty).

   *Status (branch): open.* No TOTP, WebAuthn, AAL2 challenge or recovery-code code in `apps/site/src`. `apps/site/src/pages/Account.tsx` only maps a `second_factor_required` error to text. Decision: `docs/user-actions.md` item 8.
4. **B. Provider-key request shape.** Site `Settings.tsx` sends `{provider, apiKey}` (type `ProviderKeyRequest` in `apps/site/src/lib/contracts.ts`). The live handler `saveKey` (repo `supabase/functions/ocade-provider-keys/handler.ts` L40) accepts only `{key}` matching `^[A-Za-z0-9_-]{20,256}$` and has no provider field, so the site's POST gets 400.

   *Status (branch): closed in site code.* `apps/site/src/lib/edge-api.ts` (`saveProviderKey`) and `apps/site/src/lib/contracts.ts` send `{key}` only, matching `supabase/functions/ocade-provider-keys/handler.ts` L40. Not deployed; the live worker is unchanged.
5. **B. Provider-key origin.** The same function requires `Origin: https://ocade.in` (L21) and hard-codes CORS to it. A replacement site on any other origin (preview, new host) gets 403. Fix the allow-list before cutover.

   *Status (branch): open.* `supabase/functions/ocade-provider-keys/handler.ts` L14 and L21 still allow only `https://ocade.in`. The owner/verification-only gate in `supabase/functions/ocade-provider-keys/index.ts` L28-30 is also unchanged: `docs/user-actions.md` items 6 and 43.
6. **B. Account and key UI host.** Zone route `ocade.in/account/*` sends `/account/*` to `ocade-account`. Site: `/account` SPA route (account deletion) plus `Settings.tsx`. The new site cannot serve `/account/*` while the route stands. Remove the route or move the page.

   *Status (branch): site side closed.* The page is `/account-settings` (`apps/site/src/App.tsx`), and `App.tsx` states `/account` is not a site route. The live zone route is unchanged and needs cutover: `docs/user-actions.md` items 39-40.
7. **B. Account deletion.** Site calls edge function `ocade-account-delete`, which is only in `functions-pending` (README). Live uses server fn `deleteMyAccount` (aal2).

   *Status (branch): open.* `apps/site/src/pages/Account.tsx` calls `deleteAccount` in `apps/site/src/lib/edge-api.ts`, which invokes `ocade-account-delete`. That function exists only in `supabase/functions-pending/ocade-account-delete/`, and migration `supabase/migrations-pending/20261210000300_ocade_account_deletion.sql` is pending. Owner: `docs/user-actions.md` items 10 and 42.
8. **B. Device pairing.** Site calls `ocade-device-pair` (pending only). Live uses the signed device protocol `/api/jarvis/enroll|device|continue` and `approveJarvisDevice`. Site has no device signing.

   *Status (branch): open.* `apps/site/src/pages/ConnectComputer.tsx` calls `startDevicePairing`, which posts to `ocade-device-pair/start` (`apps/site/src/lib/edge-api.ts`). The function exists only in `supabase/functions-pending/ocade-device-pair/`. Owner: `docs/user-actions.md` items 5 and 42.
9. **B. Missing edge function and RPCs.** `ocade-intelligence-service` is absent from the repo, and the live server background model depends on it. Twelve live RPC names have no migration definition (section 2), including push subscribe/unsubscribe, staff suspend and account-deletion, and second-factor set-up helpers.

   *Status (branch): open.* No `ocade-intelligence-service` under `supabase/`. No migration in `supabase/migrations/` or `supabase/migrations-pending/` creates any of the 12 names. Eleven are defined in `supabase/security-review/functions.sql`, a snapshot of production function definitions that is not a migration. `ocade_case_conversations` is defined nowhere in the repo.
10. **B. Security headers and canonical redirect.** Live sets CSP, HSTS, COOP/COEP isolation, Permissions-Policy, CORP, and 308 canonicalization (`www`, `http`). Site: no HTTP headers config in repo (no `_headers`, wrangler, or server). The only CSP is a build-time `<meta http-equiv="Content-Security-Policy">` injected by `strictCsp` in `apps/site/vite.config.ts`; HSTS, COOP/COEP, Permissions-Policy, CORP and the 308 redirect are absent. Must be reproduced at the edge.

   *Status (branch): open.* `apps/site/` has no `_headers`, wrangler config or server. `apps/site/vite.config.ts` `strictCsp` injects only the CSP meta tag. Edge reproduction is not in the repo.

Non-blocking gaps (live features not in apps/site):
11. Routes not in site: `/about`, `/help`, `/ocade-jarvis`, `/pricing`, `/privacy`, `/terms`, `/reset-password` (live set-password form), `/robots.txt`, `/sitemap.xml`, `/agent/$file` (R2 downloads), `/api/offline/bytes/$release` (signed release bytes), `/_authenticated/library`, `/_authenticated/admin` (staff console, 23 `staff.functions` server fns in server-functions.md).

   *Status (branch): open* for every listed route except `/account`, which moved (gap 6). `apps/site/src/App.tsx` routes are `/`, `/auth`, `/auth/callback`, `/auth/verify`, `/sign-in`, `/account-settings`, `/connect`, `/task`, `/settings` and `*`. None of the others is present. No privacy or terms document exists: `docs/user-actions.md` item 29.
12. Companion download: site `COMPANION_DOWNLOAD_URL = /downloads/ocade-companion` (`apps/site/src/lib/companion.ts`), no live route serves it. Live serves the agent via `/agent/$file` from R2 `OCADE_MODELS`.

   *Status (branch): open.* `apps/site/src/lib/companion.ts` defaults to `/downloads/ocade-companion` (overridable by `VITE_COMPANION_DOWNLOAD_URL`). `apps/site/` has no `public/` directory to serve it. Installer items: `docs/user-actions.md` items 30a and 66.
13. JARVIS/chat surface: about 25 JARVIS server fns and conversation/message tables (`ocade_conversations`, `ocade_messages`, `jarvis_*`: activity, tasks, devices, schedules, permissions, memories), generation permits. Site `Task.tsx` uses `unavailableTransport`.

   *Status (branch): open.* `apps/site/src/pages/Task.tsx` defaults to `unavailableTransport` (`apps/site/src/lib/task-transport.ts`), which rejects every start and control call with `TASK_BACKEND_MISSING`. No web task contract exists. Decision: `docs/user-actions.md` item 4.
14. Offline (IndexedDB `ocade-offline-journal`, `ocade-offline-usage`, lease signing keys). Not in site.

   *Status (branch): open.* No IndexedDB, service-worker or offline code in `apps/site/src`.
15. Web push: `ocade_push_subscribe/unsubscribe`, `ocade_save_notification_preferences`, `ocade_mark_all_notifications_read`, `ocade_record_notification`. `WEB_PUSH_PRIVATE_KEY` is referenced but not bound.

   *Status (branch): open.* No push-subscription or notification-preference code in `apps/site/src`. `ocade_push_subscribe` appears only in `supabase/security-review/functions.sql`.
16. Realtime channel `jarvis-actions`, and storage buckets `library`, `avatars`. Not in site.

   *Status (branch): open.* No `jarvis-actions` channel and no `library` or `avatars` bucket use in `apps/site/src`.
17. Usage and entitlements: `ocade_my_usage`, `ocade_read_commercial_usage`, unlimited grants, service controls, support cases (`ocade_case_*`). Site has none.

   *Status (branch): open.* No `ocade_my_usage`, usage, entitlement or support-case code in `apps/site/src`.
18. Password reset request: live has only the set-password form; no `resetPasswordForEmail` in bundle. Site has none either. Confirm where the email is triggered.

   *Status (branch): open.* No `/reset-password` route in `apps/site/src/App.tsx`; no `resetPasswordForEmail` or `updateUser` in `apps/site/src`. Owner: `docs/user-actions.md` item 9.
19. Env naming: live server bindings are `SUPABASE_*`, site build uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`apps/site/src/lib/env.ts`). Same concept, different build. Not a runtime gap by itself.

   *Status (branch): unchanged.* `apps/site/src/lib/env.ts` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.

## 10. Redaction

- One literal Supabase publishable key appears in four inline config default blocks in the `ocade-web` bundle (B35997, B74890, B82870, B88180). Redacted: `[REDACTED]`. Location class: inline SSR and build config defaults. It is a publishable key, but it is still not written here.
- Supabase project ref appears in the bundle and in `ocade-account`. Written as `<project-ref>`.
- Literal 64-character hex strings in the bundle are server-function ids (`createSsrRpc("<hash>")`), not secrets. Not reproduced.
- No JWT, `sb_secret_`, PEM private key, or customer data literal found (scans in both bundles: JWT-shaped literals 0, secret-key literals 0, PEM private keys 0).

## 11. Not read, and why

- Zone routes: verified (section 1). The first account-level routes call returned HTTP 404 (wrong endpoint) and was replaced.
- Full worker bodies were not pasted; grep and structured parts only.
- Supabase database state (RPC bodies, RLS) was not read (read-only Supabase calls were out of scope for this task). Auth claims for RPCs are therefore inferred, not verified.
- `ocade-intelligence-service` source: not in this repo.
