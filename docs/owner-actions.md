# Owner actions

This is the short list of what only you can do or approve. Numbers in brackets refer to the full list in `docs/user-actions.md`. Nothing here has been done by the agent: no push, no production write, no Cloudflare change.

## 1. Pull request to main

Branch protection refuses direct pushes. Tell the agent to open a PR from `claude/cool-carson-2yhcaz`, rebased on main. Required on the final SHA: `All required checks pass (v3)`, `Scan lockfiles / osv-scan`, `Complete history secret scan`, CodeQL (python and javascript-typescript), branch up to date [62]. Merging to main publishes the `carcc/ocade-agent` image, deploys GitHub Pages and uploads to R2, so accept those side effects first [63].

## 2. Production Supabase

Pending migrations are in `supabase/migrations-pending/`: `20261210000000` (model registry), `0100` (device pairing), `0200` (device tasks), `0300` (account deletion), `0400` (Gemini legacy key copy), `0500` (session RPC auth), `0700` (device tasks paused), `0800` (entitlement grants set null). There is no `0600`.

- Back up first with `scripts/supabase/backup_schema.py` [36].
- Repair the migration chain before applying anything [1].
- Order: `0000`, then `0400` once the Gemini row exists in `ai_providers`, then `0100`, `0200`, `0300`. `0500` stays unapplied until you pick the session RPC caller model [2, 3, 14].
- Try each on a Supabase branch first, then verify with `supabase/migrations-pending/verify/` [64].
- Edge functions to deploy: `ocade-device-pair`, `ocade-device-tasks`, `ocade-account-delete` (all `--no-verify-jwt`), and a decision on the JWT flag for `ocade-companion-model` [42, 65].
- `ocade-intelligence` has no `contract.ts` in the repo or in the deployed bundle. Supply the real file [68].

## 3. Worker deploy and ocade.in cutover

See `docs/cutover-plan.md`. The flip has not been done. `ocade-in-site` is not deployed, the blocking parity gates are not all passing (task start, password reset, account deletion, MFA, provider-key origin), and the carve-out routes `ocade.in/api/*`, `/agent/*` and `/_serverFn/*` to `ocade-web` do not exist yet. Flipping now would break device enrolment and customer sign-in paths.

Your steps: confirm the account and zone IDs and record the current route IDs and the `ocade-web` version outside the repo [37]; approve the workers.dev deploy of `ocade-in-site` (assets-only, no routes) [38]; create the carve-out routes or sign off the outage [39]; after gates pass, approve moving `ocade.in/*`, then `www.ocade.in/*` last [40]. Rollback is re-pointing by route ID.

## 4. R2 installer publish

Run `scripts/releases/companion_publish.py` once per new version, without `--allow-overwrite`, after a dry run shows no EXISTS keys [66]. Exempt `releases/companion/` from canary prune first [52].

## 5. Supabase Auth dashboard

Add the redirect allow-list entries, including `/reset-password/update`, the workers.dev origin and the ocade.in return paths (keep `/auth/callback` until rollback closes). Update the email templates (recovery and magic-link or OTP), SMTP sender, Site URL, Google OAuth client, and session timebox [31]. Decide on leaked-password protection [33].

## 6. Repository secrets and settings

- Secrets: `GEMINI_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Also Docker Hub, signing, R2 and `LIVE_*_API_KEY` sets [45]. Set `GEMINI_API_KEY` as an edge function secret too.
- Variables, environments, branch protection and Actions settings [44, 46-49].

## 7. Legal and licence

Fill the placeholders: rights-holder legal name, governing law, legal contact, contributor terms (still MIT in `CONTRIBUTING*.md`), and sign off the "not in force" notice [27]. Confirm licence provenance for skills, marks, Ink/Yoga attribution and ffmpeg [28]. Privacy policy and terms of service do not exist [29]. Define account-deletion retention [30].

## 8. Rebrand decisions

Model-family display name, broken anchor target, breaking field renames, host switch, Portal scope, third-party pins, ratchet rename map, prompt-surface snapshot refresh, sandbox publish gate [17-25]. Also accept or fix the 17 known test failures [26].

## 9. Physical-machine tests

Windows 11, macOS and Ubuntu runs per `docs/companion-real-machine-runbook.md` (CRM-01 to CRM-10), live browser sign-in, live provider requests, 61 desktop-native items, benchmarks and soak [54-59]. Decide whether signed-artifact group 12 is waived [60].

## 10. Branches of other sessions

Nothing was deleted. Delete these yourself if you agree they are finished (from `docs/branch-manifest.md`):

- `claude/admiring-mccarthy-sep7hm`, `claude/eager-pascal-gb4nd7`, `claude/eloquent-rubin-11ersh`, `claude/great-bohr-9m39w0`, `claude/great-cori-x2ynz2`, `claude/modest-faraday-7oaojj`
- `fix/production-verification`, `fix/ocade-branding-and-license-path`, `codex/ocade-carcc-documents`
- `CARCC-OCADE-patch-1`, `CARCC-OCADE-patch-2`
- the 14 `dependabot/*` branches (close or merge the PRs instead)

Keep `main` and `claude/cool-carson-2yhcaz`.
