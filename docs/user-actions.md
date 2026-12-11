# What the owner must do before production

Compiled from eleven read-only audits on branch `claude/cool-carson-2yhcaz` (HEAD at compile time: `d99dfc22`). Each item names the doc that proves it. Items marked **agent** are still code work the coding agents can finish; they are listed so nothing is lost.

## A. Decisions

1. **Migration chain repair.** Choose a fix in `docs/migration-chain-repair-plan.md`. Confirm against live history: SQL in placeholder files `20261001091000` and `20261001093000`; live DDL of `ocade_usage_adjustments`; whether to skip six statement-less versions on replay.
2. **Apply order for pending migrations** (`supabase/migrations-pending/`): `20261210000000_model_registry`, then `20261210000400_gemini_legacy_key_copy` after the Gemini provider row exists, then `20261210000100_ocade_device_pairing`, `20261210000200_ocade_device_tasks`, `20261210000300_ocade_account_deletion`. `20261210000500_session_rpc_auth` is **do not apply** until item 3 is decided. Verify each with `has_function_privilege` on a Supabase branch first.
3. **Session RPC grants.** `ocade_list_account_sessions`, `ocade_revoke_account_session` and `ocade_revoke_other_account_sessions` are service-role only. The new `auth.uid()` check breaks service-role callers, and `authenticated` has no execute grant. Choose the caller model (user JWT plus grant to `authenticated`, or keep service-role). Proof: `fix/session-rpc-auth` report.
4. **Task start and control route.** `ocade-device-tasks` exposes only device-side routes. Choose a user-JWT start/STOP/pause/resume/take-over endpoint, or ship without task start. Proof: `apps/site/src/lib/task-transport.ts` (still a stub).
5. **Pairing direction.** Website issues the code or the companion does. Resolve `docs/protocol-crosscheck.md` mismatches 1–4. Choose live `/api/jarvis/enroll` or disable `/connect` with an explicit message (`docs/cutover-plan.md` Gate 9).
6. **Provider-key customer path.** `ocade-provider-keys` is gated to owner and verification users, so customers get 401. Approve the gate change. Also reconcile the error codes: server emits `provider_refused`, `provider_quota`, `provider_unavailable`; the client expects `BYOK_*`. Add the workers.dev origin to the allow-list (`docs/cutover-plan.md` Gates 6–7).
7. **Email sign-in.** Add a 6-digit code route, or approve the magic-link change (`docs/cutover-plan.md` Gate 4).
8. **MFA.** Build AAL2 challenge on the site, or restrict the site to non-AAL2 actions in writing (Gate 5).
9. **Password reset.** Build `/reset-password` and confirm where the recovery email triggers (Gate 13, `docs/customer-contract.md` §9 gap 18).
10. **Account deletion.** Deploy `ocade-account-delete` with a recent-auth step, or hide the control (`docs/security/auth-verification.md` rows 9–10; Gate 8). Verify every user table cascades from `auth.users` before scheduling the purge.
11. **Purge scheduler.** `pg_cron` is not installed. Enable it if the plan allows, or pick another scheduler.
12. **BYOK priority.** Model priority, then provider, or per provider first? Fix the other one. Also: a user with a BYOK key for provider X still gets managed provider Y if Y has higher priority. Confirm this is intended (`docs/model-registry.md` §3–4).
13. **Model list and caps.** Choose `model_id` values and insert them as active. Set `usage_limit_hundredths` or `usage_unlimited` on each (insert refused otherwise). Define "unlimited": companion treats any `ocade_account_unlimited` row as unlimited, while `ocade-provider-keys` accepts only `why='owner'` (`docs/model-registry.md` §3, §5).
14. **Gemini.** Insert the Gemini row in `ai_providers` (`wire_format google_gemini`, `key_secret_name GEMINI_API_KEY`). The legacy copy aborts unless exactly one matches (`docs/model-registry.md` §2, §6).
15. **Legacy key table.** Migrate `ocade-intelligence` and `ocade-provider-keys` off the legacy `ocade_*_provider_key` RPCs before dropping `ocade_provider_credentials`. Decide when and whether the copy's down migration is kept for rollback (`docs/model-registry.md` §6).
16. **Invalid keys and overcharge.** Accept that a refused key blocks until re-saved, and that a crash overcharges one use. Or fix both (`docs/model-registry.md` §6).
17. **Rebrand breaking changes.** Desktop and backend ship together: `diagnostics.share_nous` becomes `share_carcc`; gateway fields renamed (`docs/rebrand-residue.md` 183–186). Decide how long `ocade debug share --nous` stays as an alias.
18. **Model-family display name.** "OCADE 3 & 4" replaced "Hermes 3 & 4" in 22 files. Choose Hermes, OCADE or CARCC and apply it in one change (`docs/rebrand-residue.md` 148–152). `locales/fr.yaml:6885` still says Hermes; have a translator recheck the French.
19. **Broken anchor** at `ocade_state.py:30`. Choose the new target heading (`docs/rebrand-residue.md` 153–155).
20. **Host switch.** Keep `*.nousresearch.com` hosts. Switch to `carcc` mirrors only after each serves the same API (`docs/rebrand-residue.md` 130–135).
21. **Portal scope and persisted state.** Confirm Portal deletion scope (about 60 core files). Confirm provider `nous` → `carcc` mapping and that old Portal logins keep their session (`docs/rebrand-audit.md` 539–544).
22. **Third-party pins.** Keep or replace the `misaki` NousResearch pin (`pyproject.toml:531`). Keep the `hermes-cli` OAuth client id until the server registers a new one (`ocade_cli/auth_constants.py:60`). Decide `hermes-assets` host origin (`pm/artifact-mirror.json:2`).
23. **Ratchet rename map.** Review `scripts/code_health/identifier_renames.py` (`fix/rebrand-green`). It changes how the gate reads renamed identifiers.
24. **Prompt-surface snapshot.** Approve a refresh of `tests/fixtures/prompt_surface/surfaces.json` under ocade-core. Only token estimates differ; the prompt and `tools[]` are byte-identical.
25. **Sandbox publish gate** (`e13ac4e0`). Approve or refuse. Changing `sandbox-image.yml:104` to `CARCC-OCADE/OCADE-AGI` makes main pushes publish `carcc/ocade-sandbox` to Docker Hub.
26. **17 pre-existing test failures.** Accept or fix each (`docs/test-classification.md`). Reconcile with the baseline list in `docs/gate-report-baseline.md`, which names different tests.
27. **Licence.** Confirm rights-holder legal name (LICENSE line 3). Provide governing law and a legal contact (LICENSE §7). Decide contributor licence terms: `CONTRIBUTING.md`, `CONTRIBUTING.es.md` and the developer guide still say MIT. Confirm the owner named in `PROPRIETARY_SCOPE.md` (HAANS ANTONI). Sign off the "not in force" notice.
28. **Licence provenance.** Confirm the 33 OCADE-owned and 5 "community" `SKILL.md` licence values (`docs/licence-inventory.md` §8). Confirm `assets/ocade-mark-*.svg` ownership. Add Ink and Yoga MIT attribution for `ui-tui/packages/ocade-ink`. Resolve Apache headers in `tests/agent/` and the `plugins/ocade-achievements` licence. Decide whether ffmpeg LGPL builds ship (`pm/update.py:418`).
29. **Privacy policy and terms of service.** Neither exists in the site or docs. The desktop terms banner links to Portal URLs.
30. **Account-deletion retention.** Define purge job, backup retention and purged data categories (`supabase/functions-pending/ocade-account-delete/README.md`).
30a. **Companion update path.** The installer offers only `stable|main` and has no in-app updater; users re-run the new installer over the old install. Accept that, or fund an in-app updater (`apps/companion/companion/installer.py`; CRM-09).
30b. **Companion pairing code.** The companion prompts for a code; the website says it shows one. Choose which side issues the code (item 5 covers the protocol; this is the UX copy) (`docs/companion-real-machine-runbook.md`, `docs/companion-ux.md`).
30c. **Prompt-surface ruleset.** Confirm a repository ruleset requiring ocade-core approval exists on `main`. `scripts/ci/prompt_surface.py:13` says it does; `docs/main-merge-gates.md` says there are no rulesets (`scripts/ci/prompt_surface.py:13`).
30d. **Test baseline list.** `docs/gate-report-baseline.md` lists 9 red tests at `baf5e195`; `docs/test-classification.md` lists 17 pre-existing failures. The two lists do not overlap. Choose which is authoritative (item 26 covers the failures themselves).
30e. **Sandbox tests.** Two `e13ac4e0` tests are red in the baseline: `test_sandbox_image_ignores_canary_completions_of_stable_release` and `test_commit_policy_runs_bundles_and_smoke_only`. Accept CI on the final SHA as their proof, or name a different proof.

## B. Accounts, dashboards and settings

31. **Supabase Auth dashboard** (MCP cannot read these): email confirmation on or off; Site URL; redirect allow-list (add `workers.dev` origin and ocade.in return paths; keep `/auth/callback` until rollback closes); Google OAuth client id and secret; email OTP template and SMTP sender; JWT and session timebox (`docs/security/auth-verification.md` rows 5, 14–18).
32. **Stale sessions.** Decide on the 22 sessions with null `not_after` and 22 unrevoked refresh tokens older than 30 days.
33. **Leaked-password protection.** Upgrade the plan, or record acceptance of the residual risk (row 20).
34. **SECURITY DEFINER review.** Decide on the 41 authenticated-executable functions (`docs/security/supabase-advisors-2026-12-10.md` §1). Check the live body of `ocade_read_service_controls`, which `supabase/README.md` calls unguarded. Confirm the 16 RLS-no-policy tables are server-only. Check the 10 unused indexes before dropping any.
35. **Free-plan headroom doc.** `docs/supabase-free-plan-headroom.md` is not on this branch. Confirm limits and add it.
36. **Backup.** Run `scripts/supabase/backup_schema.py` dry-run, then the real run to private R2 `ocade-private-models/supabase-schema/`, before any migration.
37. **Cloudflare account and zone.** Confirm account `00d35d868eb1c8ec6fd9c862f9d1bfb8` and zone `ocade.in` (`8b3700c04da68b6f9198c6b4618a62d1`). Record existing route IDs and the deployed `ocade-web` version ID outside the repo for rollback (`docs/cutover-plan.md` P1–P2).
38. **Cloudflare deploy.** Confirm `ocade-web`'s `SUPABASE_URL` matches the site build's project ref. Create `ocade-in-site` as assets-only (or approve the agent doing it). Verify no zone route changes in the deploy output (`docs/cutover-plan.md` A2–A4).
39. **Carve-out routes.** Create `ocade.in/api/*`, `ocade.in/agent/*` and `ocade.in/_serverFn/*` pointing at `ocade-web`, or sign off the outage (Gates 1–2, 14).
40. **Cutover.** After blocking gates pass, approve editing `ocade.in/*` in place from `ocade-web` to `ocade-in-site`. Then smoke-test ocade.in. Then switch `www.ocade.in/*` last (C1–C5). Rollback is re-pointing `ocade.in/*` by route ID; delete nothing.
41. **Bucket check.** Confirm the `OCADE_MODELS` binding on `ocade-web` points at the expected R2 bucket.
42. **Edge deploys.** Deploy `ocade-device-pair`, `ocade-device-tasks` and `ocade-account-delete` with `--no-verify-jwt`. Decide the JWT flag for `ocade-companion-model`. Confirm the gateway sets `X-Forwarded-For` for `ocade-device-pair`.
43. **Provider-key origin.** Add the workers.dev origin to `ocade-provider-keys` before Phase B, or defer with sign-off (`docs/cutover-plan.md` Gate 7).
44. **GitHub environments.** Create `release-signing` (required reviewers, main only), `container-publish`, `trusted-automation`, and confirm `github-pages` (`.github/workflows/*`).
45. **GitHub secrets.** `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `VERCEL_DEPLOY_HOOK`, signing secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`, Apple API key set, MS Store set), R2 credentials, `LIVE_*_API_KEY` set (including `LIVE_CARCC_API_KEY`; delete `LIVE_NOUS_API_KEY`), `TERMUX_APT_GPG_KEY` and passphrase.
46. **GitHub variables.** `CLOUDFLARE_R2_BUCKET=ocade-releases`, `CLOUDFLARE_R2_PUBLIC_URL`, Azure signing vars, `APP_CLIENT_ID`, `MS_STORE_PRODUCT_ID`, `MS_STORE_HOLD`.
47. **Branch protection on main.** Require the check `All required checks pass (v3)`. `.github/workflows/README.md` still says v2 (stale). Linear history and conversation resolution on. 0 approvals.
48. **Actions settings.** Allow GitHub Actions to create and approve pull requests (needed by `catalog-core-imports.yml`, `catalog-dead-repos.yml`, `js-autofix.yml`).
49. **Security settings.** Enable Dependabot alerts and security updates. Disable default CodeQL setup (advanced setup covers python and javascript-typescript). Confirm code scanning is on. Check the alert counts in the UI; the API returned 403 here.
50. **Operations.** Set monitoring and alert thresholds (none in repo). Name an on-call contact and an incident contact. Set up a public status page.
51. **Rollback.** Approve a written rollback plan (repoint stable head, re-promote feeds, move Docker alias to prior digest), a drill in CI or a staging bucket, and the `allowDowngrade` check (`docs/release-runbook.md` §4).
52. **Prune policy.** Exempt `releases/companion/` and stable prefixes from canary prune, or narrow the "additive only" claim, before the first stable release (`docs/release-runbook.md` §2.3).
53. **Dependency and secret scan.** Confirm the Algolia DocSearch key `9629ec…` in `website/docusaurus.config.ts:313` is search-only. Confirm the Supabase ref in `supabase/README.md` is the public one.

## C. Physical machines and live evidence

54. **Real-machine runs** per `docs/companion-real-machine-runbook.md`: CRM-01 clean Windows 11, CRM-02 clean macOS (grant Accessibility and Screen Recording), CRM-03 Ubuntu tray, CRM-04 pairing against a live account, CRM-05 to CRM-08 typing, STOP, Take Over, network drop on each platform. Record with `scripts/ci/record_real_machine_result.py`.
55. **CRM-09** needs a newer build. **CRM-10** can now run: `ocade-companion uninstall` exists (dry run by default, confirmation, per-platform autostart removal). Run it on a real machine; see the runbook.
56. **Live browser sign-in** on ocade.in end to end with a Google account and a magic-link account (`docs/security/auth-verification.md` row 19).
57. **Live provider requests.** One request per wire format with a test key (`docs/model-registry.md` §6).
58. **Desktop-native items.** Run the 61 `desktop-native-serial` items on a physical or VM desktop, with screenshots (`docs/launch-readiness.md` group 6).
59. **Benchmarks and soak** on target hardware (`docs/launch-readiness.md` group 11).
60. **Signed release artifact.** `docs/launch-readiness.md` group 12 needs a signed artifact, but Windows signing is out of scope per your earlier instruction. Decide whether group 12 is waived.
61. **Deno edge tests.** Install Deno and run `scripts/ci/edge_function_tests.sh`, or accept CI as the only run.

## D. Authorizations (each needs your explicit go)

62. **Pull request and merge.** Branch protection refuses direct push. Tell me to open a PR. Rebase on main first. Required checks on the final SHA: `All required checks pass (v3)`, `Scan lockfiles / osv-scan`, `Complete history secret scan`, CodeQL python and javascript-typescript, branch up to date.
63. **Main-push side effects.** Accept that merging to main publishes a Docker image (`carcc/ocade-agent`), deploys GitHub Pages and uploads to R2 (`docs/ci-triggers.md`).
64. **Production apply.** Apply migrations after item 36 and item 2 order. Verify with `supabase/migrations-pending/verify/`.
65. **Deploy** `ocade-in-site` and edge functions after items 42–43.
66. **Installer publish.** Run `scripts/releases/companion_publish.py` once per new version, without `--allow-overwrite`, after the dry-run shows no EXISTS keys (`docs/companion-real-machine-runbook.md`).
67. **Prompt-surface merge.** Item 24 must be approved before any change under `tests/fixtures/prompt_surface/` merges.

68. **Missing `contract.ts` for `ocade-intelligence` and `ocade-intelligence-verification`.** Both `edge-handler.ts` files import `IntelligenceEvent`, `IntelligencePermit`, `IntelligencePrivacyPolicy`, `NormalizedAttachment`, `NormalizedMessage`, `NormalizedToolCall`, `NormalizedToolDefinition` and `NormalizedUsage` from `./contract.ts`, which is not in the repo or its history. The deployed bundles on project `sazhgaisyhkdbrooycdv` (read-only check: `ocade-intelligence` v16, `ocade-intelligence-verification` v7) contain seven files and no `contract.ts`, so the live code cannot have been built from this source. Supply the real file (or the commit it lives in). The types were not invented.
69. **Signed-in sessions list fails for ordinary accounts.** Runner click-through (e2e-fullstack, run 48688979015) shows "We could not load your sessions." on every fresh account: `POST /rest/v1/rpc/ocade_list_account_sessions` returns 403 because `20260902172411_account_session_authority.sql` grants EXECUTE to `service_role` only, while the browser calls it as the signed-in user. Fixed by the pending migration `20261211000100_session_rpc_authenticated_grant.sql` (needs owner approval to apply). The fix is a permission change (a grant to `authenticated` with a caller check; see the drafted `20261210000500_session_rpc_auth.sql`). It was not applied, to avoid changing production grants unreviewed.
70. **Bring-your-own-key status on a fresh account.** The 503 seen in the runner stack came from the production-only RPC `ocade_account_unlimited` being absent from the repo's SQL (a stand-in is in `scripts/ci/e2e-fullstack/baseline-stub.sql`). `ocade-provider-keys` now answers a valid, non-admitted account with 403 `feature_not_enabled` and the UI shows a calm "not enabled" note. Decide whether ordinary accounts should be admitted before launch, and add the RPC's SQL to the repo.
71. **Connect page keeps a used pairing code visible.** After the computer pairs, the code ("A code works once") still shows. Product copy decision: hide it on pairing, or leave.
72. **macOS Keychain is not exercised in CI.** The macOS runner has no unlocked Keychain, so the first write blocks. The e2e-companion macOS job disables the keyring backend and tests the file fallback. Verify Keychain storage on a real Mac.

## Agent work still open (not yours)

- Remove "OCADE 3 & 4" model-family rename (or apply item 18 once decided).
- Fix `fr.yaml:6885` and the broken anchor at `ocade_state.py:30` once items 18–19 are decided.
- Add a test for the legacy `NOUS_API_KEY` → `CARCC_API_KEY` import path (`env_loader`).
- Update `PROGRESS.md` (still claims 1/12) and the stale "blocks deploy" line in `docs/model-registry.md`.
- Fix the stale required-check name in `.github/workflows/README.md`.
- Create `apps/companion/README.md` (install, update, uninstall) and `docs/companion-dependency-licences.md` (LGPL notices for pystray and python-xlib, with licence metadata checked). Add companion entries to `docs/licence-inventory.md` (it excludes `apps/`). Ship LGPL texts and a source offer in the installer bundle.
- Record the CI run counts for the final SHA in `PROGRESS.md` once CI finishes.
- ~~Build the CRM-10 uninstaller~~ Done: `ocade-companion uninstall` (Windows `%` path fix included). Real-machine run still yours.
- ~~Site task transport, MFA enrolment UI~~ Done (task start contract aligned; `/security` page). Provider-key customer path and password reset ship; they still need production Supabase settings (see owner list).
- Final report.
