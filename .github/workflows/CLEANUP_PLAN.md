# Workflow inventory and cleanup plan

Scope: every file under `.github/workflows/` at base commit `781765a7`.
Deletion rule: only files whose only references are to obsolete,
non-existent resources. No such file was found, so **no workflow file was
deleted** in this pass.

**Evidence limitation:** the GitHub Actions API is blocked (403) for this
session. Run history, run durations, failure rates and last-success dates
could not be fetched. Every "redundant" or "dead" judgment below comes from
the YAML and the reusable-workflow call graph only. Confirm against run
history before removing anything.

## Counts

- Workflow files: **55** (`.yml`/`.yaml`). `README.md` in that directory says
  47 and indexes only 46 files. Nine files are missing from its index (listed
  below).
- Reusable-only (`workflow_call` and no own triggers): **17**. Every one has a
  caller except `archive-inputs.yml`, which also has its own `push` trigger
  but its `workflow_call` has no caller.
- Own `schedule` triggers: **10**. `pull_request` triggers: **15**. `push`
  triggers: **18**.
- Obsolete-name hits (`ocade-agent` 6 files, `carcc/ocade-agent` 1 file
  (`docker.yml`), `vercel` 2 files (comments only), `hermes` 0, `docsearch`
  0). Windows-specific hard-coded paths in 3 files. `nous` matches 12 files
  (env blanking of `NOUS_API_KEY`, a live provider, not obsolete).
- Files not in README index: 9 (`catalog-core-imports`, `catalog-dead-repos`,
  `companion-keychain`, `deploy-account-portal`, `frontend-platforms`,
  `production-endpoints`, `security`, `site-verification`, `supabase-functions`).

## Deletions made in this pass

None. No file references only obsolete, non-existent resources:

- Every `github.repository ==` guard names `CARCC-OCADE/OCADE-AGI` (this repo).
- The Vercel deploy job is already gone from `deploy-site.yml`. The two
  remaining `vercel` hits are comments in `deploy-site.yml` and
  `docs-search-monitor.yml`.
- `deploy-account-portal.yml` (Cloudflare) is recent and live; kept.

## Inventory

Triggers in parentheses: `paths` = path filter. Runner `matrix` = runner taken
from a matrix or expression. "flag refs" are raw grep hits, not verdicts.

| # | File | Name | Triggers | Runner(s) | Obsolete / flag refs | Notes |
|---|---|---|---|---|---|---|
| 1 | `archive-inputs.yml` | Archive pinned PM inputs | push (paths), workflow_call, workflow_dispatch | ubuntu-24.04 | - | workflow_call has no caller (README acknowledges). Owner: drop call trigger. |
| 2 | `bootstrap-installer-build.yml` | Bootstrap installer build | workflow_dispatch | macos-15, windows-2025 | windows (runner) | Dispatch-only signed-artifact build. Distinct from bootstrap-installer.yml. |
| 3 | `bootstrap-installer.yml` | Bootstrap installer | workflow_call | ubuntu-24.04, windows-2025 | ocade-agent, windows (runner) | Gate for installer changes, called from ci.yaml. |
| 4 | `canary-e2e.yml` | Canary E2E | workflow_dispatch | ubuntu-24.04 | windows (runner) | Dispatch-only; duplicates the ci / install-e2e / windows-live calls that stable-release.yml already makes daily. Owner: keep as manual replay or drop. |
| 5 | `canary-release.yml` | Canary Release | schedule, workflow_dispatch | ubuntu-24.04 | - | - |
| 6 | `catalog-core-imports.yml` | Catalog core imports index | schedule, workflow_dispatch | ubuntu-24.04 | - | Not listed in README index. Scheduled bot PR. |
| 7 | `catalog-dead-repos.yml` | Catalog dead repos | schedule, workflow_dispatch | ubuntu-24.04 | - | Not listed in README index. Scheduled bot PR. |
| 8 | `catalog-tests.yml` | Catalog tests | workflow_call | ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete) | - |
| 9 | `ci-review-comment.yml` | CI review comment | workflow_run | ubuntu-24.04 | - | - |
| 10 | `ci.yaml` | CI | workflow_dispatch, workflow_call, pull_request, push | ubuntu-24.04 | windows (runner) | - |
| 11 | `companion-keychain.yml` | Companion native keychain verification | workflow_dispatch, pull_request (paths), push (paths) | matrix | windows (runner) | Not in README index. PR/push paths overlap site-verification.yml (apps/desktop/electron/companion/**). |
| 12 | `deploy-account-portal.yml` | Deploy account portal | push (paths), workflow_dispatch | ubuntu-24.04 | - | Not in README index. Live Cloudflare deploy (recent). Keep. |
| 13 | `deploy-site.yml` | Deploy Site | release, push (paths), workflow_dispatch | blacksmith-4vcpu-ubuntu-2404 | ocade-agent, vercel, windows (runner) | Live GitHub Pages deploy. Vercel job removed; only a comment mentions Vercel (line ~197). Docs host ocade-agent.carcc.com still referenced. Owner: confirm host. |
| 14 | `desktop-bundle-smoke.yml` | Desktop bundle smoke | workflow_dispatch, workflow_call | macos-15, matrix, ubuntu-24.04 | windows (runner) | Also dispatchable; called by desktop-bundled-release.yml. |
| 15 | `desktop-bundled-release.yml` | Desktop Bundled Release | workflow_call, workflow_dispatch | macos-15, matrix, ubuntu-24.04, ubuntu-24.04-arm, windows-2025 | windows (runner) | - |
| 16 | `docker.yml` | Docker Build, Test, and Publish | pull_request, push, workflow_call | matrix, ubuntu-24.04 | ocade-agent, Carcc/ocade-agent, nous (NOUS_API_KEY blank / provider name, not obsolete) | Publishes IMAGE_NAME carcc/ocade-agent (line 65, manifest line ~744). Obsolete-name candidate, but it is the live publish target in code. Owner: confirm Docker Hub repo name before any change. |
| 17 | `docs-search-monitor.yml` | Docs Search Monitor | schedule, workflow_run, workflow_dispatch | ubuntu-24.04 | ocade-agent, vercel | Live Algolia/browser probe of ocade-agent.carcc.com; comments mention Vercel access controls. Keep. |
| 18 | `docs-site-checks.yml` | Docs Site Checks | workflow_call | ubuntu-24.04 | - | Docs lane from ci.yaml. Scope differs from site-verification.yml. |
| 19 | `e2e-desktop-core.yml` | E2E Desktop core | workflow_call | ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete) | - |
| 20 | `e2e-desktop-update.yml` | E2E Desktop update | workflow_call | matrix | nous (NOUS_API_KEY blank / provider name, not obsolete) | - |
| 21 | `e2e-desktop.yml` | E2E Desktop | workflow_call | ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete) | Wired into ci.yaml with bare `if: false` (dead). Owner: remove job and ci.yaml reference together. |
| 22 | `frontend-platforms.yml` | Native frontend contracts | workflow_call | matrix | windows (runner) | Not in README index. Native Electron/Ink contracts; overlaps js-tests.yml on frontend lane. Owner: check scope split. |
| 23 | `install-e2e-macos-run.yml` | install-e2e macos leg | workflow_call | macos-15 | - | - |
| 24 | `install-e2e-red.yml` | Canary E2E red tracker | workflow_dispatch | ubuntu-24.04 | - | - |
| 25 | `install-e2e-run.yml` | Install & Update E2E (reusable) | workflow_call | matrix | - | - |
| 26 | `install-e2e-windows-run.yml` | install-e2e windows leg | workflow_call | matrix, windows-2025 | ocade-agent, windows (runner) | Comment cites D:\a\ocade-agent checkout path (comment only). |
| 27 | `install-e2e.yml` | Install & Update E2E | workflow_dispatch, workflow_call | ubuntu-24.04 | windows (runner) | - |
| 28 | `js-autofix.yml` | auto-fix lint issues & formatting | push (paths), workflow_dispatch | ubuntu-24.04 | - | - |
| 29 | `js-tests.yml` | JS Tests | workflow_call | ubuntu-24.04 | - | - |
| 30 | `label-rerun.yml` | Label rerun | pull_request | ubuntu-24.04 | - | - |
| 31 | `lint.yml` | Lint (ruff + ty) | workflow_call | ubuntu-24.04 | windows (runner) | - |
| 32 | `live-providers.yml` | Live provider canaries | push, workflow_dispatch | ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete) | Tag trigger `v*`. Refs LIVE_NOUS_API_KEY (provider still present). |
| 33 | `nix.yml` | Nix flake check | pull_request, push, workflow_call | ubuntu-24.04 | - | Own PR/push run; also called by stable. Not redundant with ci.yaml (ci excludes Nix by design). |
| 34 | `osv-scanner.yml` | OSV-Scanner | push, pull_request, schedule, workflow_dispatch | (none; no jobs run on a runner) | - | Header says per-push/PR plus weekly; ci.yaml line ~363 and README say weekly only; README says advisory, header says blocking. Contradictory. Owner: decide. |
| 35 | `plugin-catalog-ci.yml` | Plugin Catalog CI | pull_request (paths) | ubuntu-24.04 | - | - |
| 36 | `pm-bundle.yml` | PM Bundle | workflow_dispatch, workflow_call, pull_request (paths) | matrix | windows (runner) | - |
| 37 | `production-endpoints.yml` | Production public endpoint smoke | workflow_dispatch, push, pull_request (paths), schedule | ubuntu-24.04 | - | Not in README index. Daily probe of ocade.in; overlaps docs-search-monitor and skills-index-freshness in purpose (different hosts). |
| 38 | `remote-backends.yml` | Remote terminal backends | workflow_call | ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete) | - |
| 39 | `repo-guards.yml` | Repository guards | workflow_call | ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete), windows (runner) | - |
| 40 | `rust-tests.yml` | Rust tests | workflow_call | ubuntu-24.04 | windows (runner) | - |
| 41 | `sandbox-image.yml` | Sandbox desktop image | pull_request (paths), workflow_run, schedule, workflow_dispatch | matrix, ubuntu-24.04 | - | - |
| 42 | `security.yml` | Security | push, pull_request, workflow_dispatch, schedule | ubuntu-24.04 | - | Not in README index. Gitleaks + CodeQL; no overlap found with osv-scanner. |
| 43 | `site-verification.yml` | Site and Companion verification | workflow_dispatch, pull_request (paths) | matrix | windows (runner) | Not in README index. Overlaps supabase-functions.yml (supabase/functions/**) and companion-keychain.yml (companion/**) on PRs. |
| 44 | `skills-index-freshness.yml` | Skills Index Freshness Check | schedule, workflow_dispatch | ubuntu-24.04 | ocade-agent | Probes ocade-agent.carcc.com skills-index.json; comment says it watches the same host as check-catalog-cors. Keep. |
| 45 | `skills-index.yml` | Build Skills Index | schedule, workflow_dispatch, push (paths) | ubuntu-24.04 | - | - |
| 46 | `stable-release-publication.yml` | Stable Release Publication | workflow_dispatch, workflow_run | ubuntu-24.04 | - | - |
| 47 | `stable-release.yml` | Stable Release | workflow_dispatch | ubuntu-24.04 | windows (runner) | - |
| 48 | `supabase-functions.yml` | Supabase Edge Function verification | workflow_dispatch, pull_request (paths), push (paths) | ubuntu-24.04 | - | Not in README index. Overlaps site-verification.yml on supabase/functions/** paths. |
| 49 | `termux-verify.yml` | Termux verification | push (paths), pull_request (paths), workflow_dispatch, workflow_call | ubuntu-24.04, ubuntu-24.04-arm | - | - |
| 50 | `tests-os.yml` | OS-specific tests | workflow_call | matrix, windows-2025 | nous (NOUS_API_KEY blank / provider name, not obsolete), windows (runner) | Calls windows-install-update-e2e.yml (e2e_upgrade lane). |
| 51 | `tests.yml` | Tests | workflow_call | matrix, ubuntu-24.04 | nous (NOUS_API_KEY blank / provider name, not obsolete) | - |
| 52 | `windows-bundle-sdk.yml` | Windows bundle SDK | pull_request (paths), workflow_dispatch | matrix | windows (runner) | - |
| 53 | `windows-desktop-attach-e2e.yml` | Windows Desktop attach E2E | workflow_dispatch, push | windows-2025 | nous (NOUS_API_KEY blank / provider name, not obsolete), windows (runner) | Iteration-branch only (wine2e-desktop/**) plus dispatch; no caller. Owner: archive candidate. |
| 54 | `windows-install-update-e2e.yml` | Windows install + update E2E | workflow_call, workflow_dispatch, push | ubuntu-24.04, windows-2025 | nous (NOUS_API_KEY blank / provider name, not obsolete), windows (runner) | Also dispatch/iteration branch; called by tests-os.yml. Uses C:\Users paths (runner-specific, intentional). |
| 55 | `windows-venv-e2e.yml` | Windows venv-holder live E2E | push, workflow_call | windows-2025 | windows (runner) | Iteration branch wine2e/** (header says delete or keep dormant after venv work lands). Called by stable and canary-e2e. |

## Redundancy and overlap candidates (owner review, not acted on)

1. **OSV scanning contradicts itself.** `osv-scanner.yml` header says it runs on
   every push and PR and that vulnerabilities block the gate. `ci.yaml`
   (line ~363) and `README.md` say it is weekly only and advisory. Decide the
   intended behaviour, then fix the code or the docs.
2. **Supabase functions checked twice on PRs.** `supabase-functions.yml` and
   `site-verification.yml` both own `supabase/functions/**`. Keep one owner.
3. **Companion code checked twice on PRs.** `companion-keychain.yml` and
   `site-verification.yml` both own `apps/desktop/electron/companion/**`.
4. **Live-endpoint probes.** `production-endpoints.yml` (daily, ocade.in),
   `docs-search-monitor.yml` (6-hourly, ocade-agent.carcc.com) and
   `skills-index-freshness.yml` (4-hourly, ocade-agent.carcc.com) overlap in
   purpose. Check whether the freshness and CORS checks belong in one probe.
5. **`canary-e2e.yml`** (dispatch only) repeats the `ci`, `install-e2e` and
   `windows-live` calls that `stable-release.yml` already makes daily. Keep as a
   manual replay or drop.
6. **`e2e-desktop.yml`** is called by `ci.yaml` with a bare `if: false`. It is
   dead code. Remove the job and its `ci.yaml` reference together.

7. **`frontend-platforms.yml`** and `js-tests.yml` both run on the frontend
   lane. Confirm the native-contract and JS-test scopes do not duplicate
   Electron or Ink builds.
8. **Iteration-branch Windows workflows.** `windows-desktop-attach-e2e.yml` has
   no caller and only runs on `wine2e-desktop/**` or dispatch. Archive
   candidate. `windows-venv-e2e.yml` header already says delete or keep
   dormant.
9. **`archive-inputs.yml`** `workflow_call` has no caller. Drop the call
   trigger.

## Obsolete-name items (owner confirmation needed, not deleted)

- `docker.yml` publishes `carcc/ocade-agent` (line 65, manifest ~744). The
  sandbox image uses `carcc/ocade-sandbox`. Confirm the Docker Hub target
  before renaming anything.
- `deploy-site.yml` line ~197 comment and `docs-search-monitor.yml` header
  mention Vercel. Comments only; no job.
- Several files use `ocade-agent.carcc.com` as the docs host. Confirm the
  host is still live.
- `NOUS_API_KEY: ''` appears in 11 files. Confirm the Nous provider is still
  supported before removing the blanking.
- Windows-specific paths are runner-specific and intentional: `C:\Users` in
  `windows-install-update-e2e.yml`, `HKLM` read in `windows-venv-e2e.yml`, and
  a `D:\a\ocade-agent` path in a comment in `install-e2e-windows-run.yml`.

## Follow-ups (not in this pass)

- Re-index `.github/workflows/README.md`: 55 files, not 47. Add the nine
  missing files and remove the stale OSV and E2E descriptions.
- Pull run history from the Actions UI (API blocked here) to rank the
  candidates by cost and failure rate before any removal.
