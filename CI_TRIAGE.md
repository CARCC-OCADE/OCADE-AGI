# CI triage, review branch `claude/eloquent-rubin-11ersh`

Full CI dispatched at `1ae6fdee` (run `48030362938`, still running when written). Dispatch enables E2E lanes the PR
run skipped, so some failures below are new evidence, not regressions from the fix commit.

| Group | Failing checks | Root cause | State |
|---|---|---|---|
| A. Stale nix hash | `pnpm deps hash`, `nix flake check` on `0d92d2db` | `nix/pnpm-deps-hash` older than `pnpm-lock.yaml` | Fixed from the cloud run's own `got:` hash; confirm in the new run |
| B. Authorization | `Python tests / e2e` (`tests/gateway/test_native_role_reauthorization.py`, multiplex mode) | Cloud trace (run `48038825282`, role IDs only) showed the post-I/O policy reload returned the entry-time role set after `.env` changed. Cause: `agent/prepared_scopes.py` replays a prepared secret snapshot that only Ocade's own `.env` writes retire. | Fix pushed in `plugins/platforms/discord/adapter_authorization.py`: reload secrets fresh, off the loop, fail closed; waiting for CI proof |
| C. macOS launchd | `OS-specific tests / macOS-only tests`: 5 failures in `tests/ocade_cli/test_update_launchd_fleet_restart.py` | Unknown; macOS-only; earlier `test_stop_kills_chat_processes` failure not reproduced in this run | Open |
| D. Missing release baseline | `Python tests / e2e-upgrade (*)`, Windows install/update E2E | History is complete (101 commits, no shallow clone) but has no release tag locally or on origin. `OCADE_E2E_UPGRADE_BASE` accepts a commit. | No genuine baseline exists and no tag is created. Any upgrade run must use an isolated commit baseline and be labelled "isolated test build, not a release"; until then these lanes are unverified |
| E. Desktop update E2E (Linux) | 3 jobs, `locator.click` timeout 30 s | Unknown | Open |
| F. OSV | `Scan lockfiles / osv-scan` | `chrono 0.4.45` RUSTSEC-2026-0543, no patched release | Open, no ignore added |
| G. CodeQL | 376 alerts (3 critical, 348 high) | Mostly clear-text logging of URLs and values; only 105 annotations readable; alert API 403 | Open |

Nix hash fix (A) cannot be confirmed by dispatch: `nix.yml` has no `workflow_dispatch`; it runs on PRs and main only.
