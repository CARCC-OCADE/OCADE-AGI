# Cutover plan: ocade-in-site replaces ocade-web on ocade.in

Status: planning only. Nothing in this document has been executed. No Cloudflare resource was created, changed or deleted, nothing was pushed, and no route was touched.

Sources:
- Readiness snapshot: `git show 010edec2:docs/cloudflare-readiness.md` (branch `docs/cloudflare-readiness`). It records that `ocade-in-site` did not exist in the account at snapshot time.
- Parity gap list: `git show c25c0c04:docs/customer-contract.md`, section 9 (branch `docs/customer-contract-audit`). Gap numbers below ("gap N") refer to that section.
- Site source: `apps/site` on `claude/cool-carson-2yhcaz`.
- Prior auth review: `docs/security/auth-verification.md` (row 9 is the account-deletion gap).

Neither source doc is committed in this worktree. Only the plan is.

## 0. Current state (as of the readiness snapshot)

| Item | State |
|---|---|
| Zone `ocade.in` route `ocade.in/*` | `ocade-web` |
| Zone route `www.ocade.in/*` | `ocade-web` |
| Zone route `ocade.in/account/*` | `ocade-account` |
| Zone route `ocade.in/oauth/client-metadata.json` | `ocade-oauth-metadata` |
| Worker `ocade-web` | live, keep untouched |
| Worker `ocade-in-site` | not yet deployed |

The more specific routes win over the catch-all. `ocade.in/account/*` and the OAuth metadata route therefore keep matching after the catch-all moves.

Cloudflare's static-assets docs confirm the SPA setting needed for `ocade-in-site`: `[assets] not_found_handling = "single-page-application"` with an `assets.directory` pointing at the build output. The Vite build of `apps/site` writes to the default `dist/`.

## 1. Preconditions (read-only)

P1. Record the current four route records: route ID, pattern, script name. Rollback depends on these IDs. Store them outside the repo.

P2. Record the currently deployed version of `ocade-web`, so it can be identified if it ever needs to be redeployed. Do not redeploy it as part of this plan.

P3. Confirm the Supabase project that `ocade-web` uses (`SUPABASE_URL`) is the same project the site build will use (`VITE_SUPABASE_URL`). Compare project refs only; do not print keys. Supabase-js stores sessions under `sb-<project-ref>-auth-token` in the origin's localStorage. Because `ocade.in` is the same origin before and after cutover, signed-in users keep their session only if the site uses the same project and a compatible supabase-js storage format.

## 2. Phase A: build and deploy ocade-in-site to workers.dev

A1. Build `apps/site`. Confirm the output is `dist/` with an `index.html`.

A2. Create the deploy config for `ocade-in-site` as an assets-only Worker. It must:
- set `name = "ocade-in-site"`;
- set `[assets] directory = "./dist"` and `not_found_handling = "single-page-application"`;
- set `workers_dev = true`;
- contain no `routes` and no `custom_domain` entry.

A3. The `routes` omission is a hard gate. If the config declares `ocade.in/*`, a plain `wrangler deploy` would cut over the zone without the later steps. Verify the deploy output shows no route changes.

A4. Deploy to workers.dev only. Record the workers.dev URL. Parity checks run against that origin in Phase B.

Note: the workers.dev origin is not `https://ocade.in`. Gaps 5 and 6 depend on the origin, so they are checked as described in their gates.

## 3. Phase B: parity gate list

Each gate is numbered. A gate passes only with the evidence recorded. "Blocking" gates must all pass before Phase C. "Non-blocking" gates may be waived only with a written sign-off that names the gap.

Gate 1 (gap 6, blocking): the site's `/account` route is renamed and nothing in the site builds to `/account` or `/account/*`.
- Evidence: `grep` of `apps/site/src` and the build output finds no `/account` links. The old route no longer exists. The new path (for example `/account-settings`) returns the SPA shell on workers.dev.
- The rename must not use `/account/...`, because `/account-settings` does not match the zone pattern `ocade.in/account/*`.

Gate 2 (gap 6, blocking): the rename covers every touchpoint, not only the route.
- `apps/site/src/App.tsx` route `account`.
- `apps/site/src/components/Layout.tsx:24` nav link to `/account`.
- `apps/site/src/lib/safe-url.ts:14`, where `safeReturnPath` falls back to `/account`.
- `apps/site/src/lib/safe-url.test.ts:25`, which asserts the `/account` fallback.
- Evidence: the unit tests for `safe-url` pass with the new fallback, and an unauthenticated sign-in with no `next` lands on the new page.

Gate 3 (gap 1, blocking): Supabase Auth redirect allow-list covers every redirect the site sends.
- The site sends `redirectTo` and `emailRedirectTo` as `${origin}${returnPath}` (`SignIn.tsx:37,54`). The workers.dev origin and `https://ocade.in` must both be allowed for each return path the site uses.
- The live `/auth/callback` entries stay in the list until rollback is closed (see section 6).
- Evidence: Google sign-in and email sign-in complete on workers.dev and land on the expected page.

Gate 4 (gap 2, blocking): the email sign-in method is decided.
- Live uses a 6-digit code entered on `/auth/verify` (`verifyOtp`). The site sends a magic link (`emailRedirectTo`) and has no verify route.
- Pass only when one of these is chosen and recorded: add the code entry route to the site, or sign off on the magic-link difference as a product change.

Gate 5 (gap 3, blocking): second factor is decided and enforced.
- Live has TOTP/WebAuthn enrolment, `/auth/challenge`, recovery codes, and `requireAssurance` on about 25 high-risk server functions. The site has no MFA code.
- Evidence: a user with a verified second factor who signs in on the site cannot reach a high-risk action without a second-factor step. Either the challenge is implemented on the site, or the site is limited to actions that do not need AAL2 and this is written down.

Gate 6 (gap 4, blocking): provider-key request shape matches.
- `Settings.tsx` sends `{provider, apiKey}`. The live handler `saveKey` (`supabase/functions/ocade-provider-keys/handler.ts:40`) accepts only `{key}` matching `^[A-Za-z0-9_-]{20,256}$`. A POST from the site gets 400 today.
- Evidence: a save on workers.dev returns 200 and the key is stored. The fix is either the site or the handler; a handler change is a Supabase function deploy and needs its own approval.

Gate 7 (gap 5, blocking unless deferred with sign-off): provider-key origin allow-list.
- `ocade-provider-keys` requires `Origin: https://ocade.in` (`handler.ts:21`) and hard-codes CORS to it. Requests from workers.dev get 403.
- Two accepted options, one must be chosen:
  - (a) before Phase B, add the workers.dev origin to the allow-list. This is a handler change, so it needs approval; or
  - (b) defer this gate to Phase D and run it immediately after cutover, with rollback ready. Record the deferral here.

Gate 8 (gap 7, blocking): account deletion has a real path.
- The site's `Account.tsx:35` calls `ocade-account-delete`. That function is pending only and not deployed (`docs/security/auth-verification.md` row 9: "A deletion request returns a function-not-found error").
- Evidence: either the deletion control is hidden on the site with a note, or the site calls a deployed function with a recent-auth check. Pass only when the preview never shows a false "deleted" state.

Gate 9 (gap 8, blocking): device pairing uses the live protocol or is disabled.
- `ConnectComputer.tsx` calls `ocade-device-pair` (pending only). Live pairing is `/api/jarvis/enroll`, `/api/jarvis/device`, `/api/jarvis/continue` with signed headers, plus `approveJarvisDevice`.
- Evidence: the `/connect` page either is disabled with an explicit message, or completes pairing against the live endpoints. The live endpoints themselves are covered by Gate 14.

Gate 10 (gap 9, blocking): backend dependencies exist.
- `ocade-intelligence-service` is absent from the repo. Twelve RPC names called by the live bundle have no migration definition (contract section 2, list at line 115). These include push subscribe/unsubscribe, staff suspend, account deletion and second-factor helpers.
- Evidence: the production database lists all twelve RPCs (read-only check), and the service's status is recorded. Missing items must have a written decision. This gate is not a site change.

Gate 11 (gap 10, blocking): security headers and canonical redirect exist at the edge.
- The site has only a build-time CSP (`strictCsp` in `vite.config.ts`). The live worker also sets HSTS, COOP/COEP on isolated paths, Permissions-Policy, CORP, and a 308 from `www` and `http` to `https://ocade.in`.
- Evidence on workers.dev: `curl -sI` shows each header. Evidence after cutover: `curl -sI http://www.ocade.in/` and `curl -sI https://www.ocade.in/` return 308 to `https://ocade.in/` with path and query kept.
- If the www route is switched before this gate passes, the redirect is lost. Section 4 switches `www` last for this reason.

Gate 12 (gap 11, blocking for public pages): public pages exist on the site or are retired on purpose.
- Live routes that the site does not have: `/about`, `/help`, `/ocade-jarvis`, `/pricing`, `/privacy`, `/terms`, `/robots.txt`, `/sitemap.xml`, `/reset-password`. The site's router has only `/`, `/sign-in`, `/account`, `/connect`, `/task`, `/settings` and a catch-all, so these currently fall through to NotFound.
- `/privacy` and `/terms` are probably linked from the Google OAuth consent screen. That is not verified in this plan, so confirm before waiving.
- Evidence: each path returns 200 on workers.dev, or is listed as intentionally retired with sign-off.

Gate 13 (gap 11, blocking for sign-in): `/reset-password` works.
- Live has a set-password form that calls `updateUser({password})` and handles `PASSWORD_RECOVERY`. The site has no such route. The email trigger for the reset itself is not visible in either the live bundle or the site (contract gap 18).
- Evidence: a recovery link opens a page that can set a password. If not implemented, the trigger must be confirmed and the omission signed off.

Gate 14 (gaps 11 and 13, blocking): endpoints used by installed devices and open tabs keep working.
- These live paths are not browser pages and will get HTML or 404 from a static SPA: `/api/jarvis/*`, `/agent/$file` (R2 download), `/api/offline/bytes/$release`, `/_serverFn/*`.
- Choose one option and record it:
  - (a) carve-out routes that point to `ocade-web`: `ocade.in/api/*`, `ocade.in/agent/*`, `ocade.in/_serverFn/*`. Add them before the catch-all moves (see section 4). They are more specific than `ocade.in/*`, so they win. They are not reachable on workers.dev and must be verified after cutover.
  - (b) accept the outage for these paths with a written sign-off naming the affected devices.
- Evidence: a signed device request reaches `ocade-web` after cutover; `/agent/<file>` returns the expected bytes.

Gate 15 (gap 18 and 19, blocking): build configuration points at the right project.
- Site uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`apps/site/src/lib/env.ts`). Live uses `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
- Evidence: the project ref in the built bundle matches the ref in `ocade-web`'s `SUPABASE_URL`. Keys are not printed. The CSP `connect-src` includes that host.

Gate 16 (gap 12, non-blocking): the companion download resolves.
- Site `apps/site/src/lib/companion.ts` links to `/downloads/ocade-companion`. Live serves the agent via `/agent/$file`. Neither path is served by `ocade-in-site`.
- Evidence: the link is updated to the live path, or the link is removed with sign-off.

Gate 17 (gaps 13 to 17, non-blocking): live features that the site does not have are accepted.
- JARVIS conversations and tasks (site `Task.tsx` uses `unavailableTransport`), offline IndexedDB features, web push, realtime channel `jarvis-actions`, storage buckets `library` and `avatars`, usage and entitlement screens, support cases, library and staff console.
- Evidence: a written list with the owner's sign-off that these are absent after cutover. The staff console (`/_authenticated/admin`) needs an explicit decision because it is the only path to staff actions.

Gate 18 (gap 19 and smoke, blocking): the sign-in surface renders and the session storage key matches.
- Evidence: a signed-in session created on the new build can be read back after a reload, and the storage key follows the `sb-<ref>-auth-token` pattern.

Gate 19 (gap 6, blocking): the existing `/account` zone route still serves the usage page after the catch-all moves.
- Evidence: read-only `curl` against `https://ocade.in/account/usage`, `https://ocade.in/account/config` (JSON, expect 200) and the `/account/client-*.js` asset. These are expected to be served by `ocade-account` both before and after cutover.

## 4. Phase C: cutover

Order matters. Each step is a PUT on an existing route record, so the zone never has a window with no route for `ocade.in/*`.

C1. Check all blocking gates in section 3 are passed, and that deferred non-blocking gates have sign-off.

C2. If option (a) of Gate 14 was chosen, create the carve-out routes `ocade.in/api/*`, `ocade.in/agent/*` and `ocade.in/_serverFn/*` pointing to `ocade-web`. While the catch-all still points to `ocade-web`, this changes nothing and is safe to add first.

C3. Update the `ocade.in/*` route record from `ocade-web` to `ocade-in-site`. Edit the existing record in place; do not delete and recreate it.

C4. Immediately run the smoke checks in section 5 against `https://ocade.in`.

C5. Update the `www.ocade.in/*` route record only after Gate 11 is passed on the apex. Until then `www` keeps `ocade-web` and its redirect.

C6. Do not touch `ocade.in/account/*` or `ocade.in/oauth/client-metadata.json`.

C7. Keep `ocade-web` deployed and unchanged. Do not delete it, and do not delete the route records.

## 5. Post-cutover smoke checks

Run after C3 and again after C5. Each is read-only.

1. `GET https://ocade.in/` returns the site shell with HTTP 200.
2. `GET https://ocade.in/sign-in` returns 200 and the site's sign-in page.
3. `GET https://ocade.in/account/usage` still returns the `ocade-account` HTML.
4. `GET https://ocade.in/account/config` returns JSON with `url` and `publishableKey`.
5. `GET https://ocade.in/oauth/client-metadata.json` returns the OAuth metadata with `Cache-Control: public, max-age=300`.
6. `GET https://ocade.in/robots.txt` and `/sitemap.xml` return 200 (Gate 12).
7. Response headers include CSP, HSTS, COOP and Permissions-Policy (Gate 11).
8. After C5, `curl -sI http://www.ocade.in/` returns 308 to `https://ocade.in/`.
9. A signed-in browser session survives a reload (Gate 18).

## 6. Rollback

Rollback re-points the existing route records. It does not delete anything.

R1. Trigger: any smoke check in section 5 fails in a way that affects customers, or a blocking gate regresses after cutover.

R2. Re-point `ocade.in/*` to `ocade-web` by editing the same route record ID recorded in P1. Then re-point `www.ocade.in/*` to `ocade-web` if C5 had run.

R3. Leave `ocade.in/account/*` and the OAuth metadata route as they are. They already point to their own workers.

R4. Carve-out routes from C2 point at `ocade-web`, which is the rollback target, so they can stay. Removing them is optional and must not happen in the same change as R2.

R5. Do not delete or redeploy `ocade-web`. Do not delete `ocade-in-site`; leave it deployed on workers.dev for diagnosis.

R6. Keep the Supabase redirect entries for `/auth/callback` and the site return paths in place until the rollback window closes. Removing them early breaks sign-in on whichever app is serving.

R7. After rollback, run section 5 checks 1 to 5 against `https://ocade.in`, and record the time the old routes were restored.

## 7. Out of scope

- No Cloudflare change, deploy or DNS edit happens under this plan. Each step needs its own approval.
- No push. Code changes for Gates 1, 2, 6, 8 and 9 are separate PRs.
- The Supabase edge function changes for Gates 6 and 7, and the database checks for Gate 10, need their own review.
