# CI triage, review branch `claude/eloquent-rubin-11ersh`

Full CI dispatched at `1ae6fdee` (run `48030362938`, still running when written). Dispatch enables E2E lanes the PR
run skipped, so some failures below are new evidence, not regressions from the fix commit.

| Group | Failing checks | Root cause | State |
|---|---|---|---|
| A. Stale nix hash | `pnpm deps hash`, `nix flake check` on `0d92d2db` | `nix/pnpm-deps-hash` older than `pnpm-lock.yaml` | Fixed from the cloud run's own `got:` hash; confirm in the new run |
| B. Authorization | `Python tests / e2e` (`tests/gateway/test_native_role_reauthorization.py`, multiplex mode) | A transport role policy revoked during SDK I/O is still admitted (`fixtures/native_role_peer.py:127`); path: `gateway/session_authority.py` `_admit_native` | Open, security-relevant; not yet reproduced locally |
| C. macOS launchd | `OS-specific tests / macOS-only tests`: 5 failures in `tests/ocade_cli/test_update_launchd_fleet_restart.py` | Unknown; macOS-only; earlier `test_stop_kills_chat_processes` failure not reproduced in this run | Open |
| D. Missing release tags | `Python tests / e2e-upgrade (*)`, Windows install/update E2E | Imported history has no reachable release tag ("no release tag reachable before HEAD") | Environment, not product code; needs a tag or fetch-depth fix, owner decision |
| E. Desktop update E2E (Linux) | 3 jobs, `locator.click` timeout 30 s | Unknown | Open |
| F. OSV | `Scan lockfiles / osv-scan` | `chrono 0.4.45` RUSTSEC-2026-0543, no patched release | Open, no ignore added |
| G. CodeQL | 376 alerts (3 critical, 348 high) | Mostly clear-text logging of URLs and values; only 105 annotations readable; alert API 403 | Open |
