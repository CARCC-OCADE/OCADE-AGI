# E2E report

## Linux full-stack site e2e

Design only. Result tables are left for the lead.

**What runs.** `.github/workflows/e2e-fullstack.yml` (push to `claude/**`, or `workflow_dispatch` with input `suite`)
starts a real local Supabase stack (CLI `supabase@2.122.1`, Docker on `ubuntu-latest`), applies the repo SQL with
psql, serves the edge functions, builds `apps/site` against the stack and serves it with `vite preview` on
`http://127.0.0.1:4173`, then runs `apps/site/playwright.fullstack.config.ts` against it. Nothing is mocked.

**Suites.** Every spec title starts with a tag, and `suite=X` runs `--grep "\[X\]"`. Each suite seeds its own users
(admin API), so suites can run on separate runners. Artifacts: `e2e-fullstack-<suite>`.

| Suite | Spec | Covers |
| --- | --- | --- |
| auth | auth.spec.ts | sign up and sign in by emailed code (code read from the local mail API), wrong code, route guard, TOTP helper vs RFC 6238 |
| mfa | mfa.spec.ts | TOTP enrol on /security (RFC 6238 from the key shown), sign out, sign in needing the code |
| reset | reset.spec.ts | /reset-password, emailed link (PKCE, same browser), /reset-password/update, password grant proves the change |
| settings | settings.spec.ts, legal.spec.ts | managed default, BYOK form validation, privacy and terms |
| byok | byok.spec.ts | real Gemini key via ocade-provider-keys: save, last four, revoke. Skipped with a console message when `GEMINI_API_KEY` is absent. Traces, screenshots and video are off for this file |
| connect-task | connect-task.spec.ts | pairing code on /connect completed as the companion does, task start on /task, device claim, STOP, sticky status. No history page exists in `App.tsx` |
| delete | delete.spec.ts | confirmation gate; deletion scheduling (see known bug) |
| layout | layout.spec.ts | no horizontal overflow or clipped controls at 375 px and 1280 px |
| a11y | a11y.spec.ts | skip link, header and form focus rings by real Tab presses |

**Local stack choices.**
- `supabase init` config is patched by `scripts/ci/e2e-fullstack/patch-config.py` (section-scoped, verified with
  tomllib): site URL and redirect URLs for 127.0.0.1:4173, TOTP enrol and verify on, rate limits raised, Studio and
  analytics off, and the confirmation, magic-link and recovery mail templates carry `E2E-CODE: {{ .Token }}` and
  `E2E-LINK: ...` markers.
- Migrations: `supabase/migrations/*.sql` then `migrations-pending/*.sql` (no `*.down.sql`), each file with
  `--single-transaction`. Old files that fail are recorded (`migrations-failing.txt`) and skipped; a failing pending
  file or a missing `profiles`, `jarvis_devices`, `ocade_device_tasks` or `ocade_device_pairings` fails the job. The six
  statements-less migrations in `MISSING_STATEMENTS.txt` cannot be applied, so their effects are absent.
  `local-platform-stub.sql` is not used (the real stack has the platform schemas).
- Functions: `functions` and `functions-pending` are copied into the scratch project; served with `--no-verify-jwt`
  (the companion's pairing call sends only `apikey`) and `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` as
  `{"default": "<key>"}` in a mode-600 env file.

**Limitations and deliberate deviations.**
1. The allowed browser Origin is a literal (`_shared/http.ts` SITE_ORIGIN, and two spots in each
   `ocade-provider-keys*/handler.ts`), not an env var. In the scratch copy only, `https://ocade.in` is rewritten to
   `http://127.0.0.1:4173`; the counts are asserted. The repo source is untouched, so production origin logic is not
   exercised.
2. Known bug surfaced: `supabase/functions-pending/ocade-account-delete/index.ts:17-18` calls `platformKey(...)` without
   the env getter that `_shared/service.ts` takes, so the worker should fail to boot. The serve step probes it; the
   deletion journey is `test.fixme` until the probe reports `ok`, then runs for real.
3. `ocade-provider-keys` admits only owner accounts or `app_metadata.production_verification = true`; the BYOK test
   seeds that flag. The save makes one real Gemini request (model listing for `gemini-3.5-flash-lite`).
4. Not verified without Docker: the CLI template and Mailpit API shapes, `--env-file` handling of `SUPABASE_*` names
   (the functions fall back to the runtime's injected keys), and every journey's timing.
5. Key hygiene: only the Playwright step receives `GEMINI_API_KEY`; `scan-artifacts.sh` greps all artifacts and
   archives for it and deletes and fails on a hit.

**Results (final SHA `5990bae1`, branch `claude/cool-carson-2yhcaz`).**

| Run | Workflow / suite | Outcome |
| --- | --- | --- |
| 48674776240 | e2e-fullstack, push, all nine suites | success (19 passed, byok skipped: no `GEMINI_API_KEY` secret) |
| 48674774274 | e2e-fullstack, dispatch, suite `mfa` | success |
| 48673995457 | e2e-fullstack, suite `auth` | success |
| 48674776104 | companion-matrix | success |
| 48674776170 | e2e-model-routing | success (live Gemini steps skipped, no secret) |
| 48674776230 | e2e-companion (ubuntu, windows, macos) | see `docs/e2e-companion.md` |

Reds found and fixed on the way (none by weakening a test):
- Stack would not start: the two `ocade-intelligence*` functions import a `contract.ts` that is not in the repo
  (owner item 68). They are dropped from the scratch project only.
- Pending migration `20261210000800` needs `ocade_entitlement_grants`, which production has but the repo SQL lacks.
  `baseline-stub.sql` creates the minimum, applied first.
- `export-env.sh` was never committed because `.gitignore` `export*` hid it.
- auth and mfa: the local stack allows one email per address per second. The specs now wait out the limit. mfa also
  asserted on the nav "Account" link, which shows at aal1, so it now waits for the challenge heading to clear.
- Site: a rejected `verifyOtp` or `signInWithOtp` left the button disabled with no message. Fixed with tests.

