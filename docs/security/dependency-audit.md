# Dependency and static-analysis audit: apps/site, apps/companion, supabase edge code (2026-12-09)

Local scan of the new code on the `audit/cool-carson-deps-2026` branch (based on
`claude/cool-carson-2yhcaz`). The GitHub Dependabot and code-scanning APIs returned 403 for this
session, so the numbers below are local scans, not GitHub alert counts. The repository owner must
check the alert counts in the GitHub UI (Security tab) or provide a token that can read them.

## Tools and versions

| Tool | Version | Scope |
|---|---|---|
| pnpm (`pnpm audit`, built in) | 12.15.0 | `apps/site/pnpm-lock.yaml`: 101 packages (15 prod, 86 dev, 34 optional) |
| npm | 10.9.9 | `npm audit` could not run: the arborist fails to build a tree from this manifest (`Cannot read properties of null`). Not used. |
| pip-audit | 2.10.1 | companion venv (Python 3.11.18, `-e apps/companion[tray,build,dev]`), 63 packages |
| ruff | 0.15.22 (repo pin) | `apps/companion`, repo config |
| bandit | 1.9.4 | `apps/companion/companion` and `build.py` |
| Node | 22.23.5 | vitest 4.1.12, tsc 6.0.3 |
| scripts/check | repo gate | 23 checks; see "Repo gate" below |

The `pnpm audit` pipeline was checked against a canary project pinned to lodash 4.17.15 and
minimist 1.2.0. It returned 7 advisories (3 moderate, 3 high, 1 critical), so the zero result for
`apps/site` is a real zero, not an unreachable endpoint.

The companion advisory's severity comes from OSV (`PYSEC-2026-1845`, aliases CVE-2025-71176 and
GHSA-6w46-j5rx-g56g). OSV publishes the CVSS 3.1 vector `AV:L/AC:L/PR:N/UI:N/S:C/C:L/I:L/A:L`, not a
score. The 6.8 score (medium) was computed from that vector.

## Dependency inventory and upper bounds

- `apps/site/package.json` pins every dependency exactly (for example `react` 19.3.0, `react-router`
  8.5.3, `@supabase/supabase-js` 2.119.2, `vite` 8.3.4, `vitest` 4.1.12). That satisfies `<next_major`
  but not the `>=floor` form of the repo rule. Left as is; changing it is a policy decision.
- `apps/companion/pyproject.toml` bounds every dependency: `httpx>=0.28.1,<1`, `keyring>=25.7.0,<26`,
  `pystray>=0.19.5,<1`, `Pillow>=13.0.0,<14`, `pyinstaller>=6.11,<7`, `pytest>=8.3,<9`,
  `hatchling>=1.25,<2`.
- `apps/companion` has no lockfile. Installs resolve to the newest version inside each bound, so
  audit results drift over time. A committed lock is the main gap on the Python side.
- `supabase/functions-pending/ocade-companion-model/index.ts` imports `npm:@supabase/supabase-js@2.110.7`,
  which differs from the site's 2.119.2. pnpm audit reports 0 advisories for 2.110.7.
  `_shared/adapters.test.ts` imports `jsr:@std/assert@^1.0.0`; it is test-only.

## Results: before and after

Severity counts (critical / high / medium / low), before the pass (`a281da2c`) and after (HEAD):

| Scope | Before | After | Shipped? |
|---|---|---|---|
| `apps/site` (pnpm audit, prod + dev, 101 packages) | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | No. The site is a Vite SPA; the runtime dependencies are `react`, `react-dom`, `react-router` and `@supabase/supabase-js`. |
| `apps/companion` runtime (httpx, keyring, pystray, Pillow and transitive) | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | Yes, in the companion package |
| `apps/companion` dev and build (pytest, pyinstaller, ruff, bandit, pip-audit) | 0 / 0 / 1 / 0 | 0 / 0 / 1 / 0 | No |
| `supabase/functions-pending` pinned `npm:` import (supabase-js 2.110.7) | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | Yes, in the Edge runtime |

Total: 1 advisory before and 1 after. pip-audit lists PYSEC-2026-1845 twice for pytest; both lines are
the same advisory, so the count is 1.

Advisories fixed in this pass: none. No dependency advisory has a fix within its current major.

## Advisory that stays

### PYSEC-2026-1845 / CVE-2025-71176 / GHSA-6w46-j5rx-g56g (pytest, medium, CVSS 6.8)

- Package: `pytest` 8.4.2 (companion `dev` extra, `pytest>=8.3,<9`).
- Fixed in: 9.0.3. That is a major bump, so it is not applied here. The repo rule keeps bounds within
  the current major; the owner must approve the change.
- Exposure: pytest through 9.0.2 uses a `pytest-of-{user}` directory under the system temp directory
  on UNIX. A local user who can pre-create that directory on a shared host can cause denial of service
  or possibly escalate privileges. The companion CI runs on single-user hosted runners. pytest is not
  in the shipped wheel or any runtime path. Residual risk: low.
- Verified fix path: with `pytest==9.0.3` in a throwaway venv, `pytest tests -q` passes all tests, the
  same as 8.4.2. The change is one line: `pytest>=9.0.3,<10` in `apps/companion/pyproject.toml`.
  Not applied.

## Fixed in this pass

Each fix has a regression test that fails on the base commit.

1. **Companion relay: engine run left untracked after a RUNNING report error.** `TaskRelay._start`
   registered the run only after the RUNNING report. A transport or queue error in between left the
   engine run running with no local record of it. The run is now stopped (best effort) before the
   error propagates. Tests: `apps/companion/tests/test_relay.py`, two cases (transport error, queue
   error). Commits: red tests, then fix.
2. **Site: return path could resolve to another origin (hardening, not reachable by an attacker).**
   `safeReturnPath` checked only the leading characters. Browsers strip tab, LF and CR before parsing a
   URL, so `/\t/host` resolves to another origin. The value comes from in-app router state set by
   `RequireAuth` (`location.pathname`), which a crafted link cannot set. Both sign-in redirect targets
   are prefixed with the site origin, so the browser keeps them on the site. Control characters are now
   rejected, and the path must resolve to the same origin. Tests: `src/lib/safe-url.test.ts`, three new
   red cases. Commits: red tests, then fix.
3. **Site: lockfile younger than the repo's 14-day release age.** The first lockfile pinned four
   transitive versions younger than `minimumReleaseAge` (20160 minutes): `tinyexec` 1.5.1 (2026-12-06),
   `tinyrainbow` 3.2.1 (2026-12-05), `source-map-js` 1.3.0 (2026-11-29), `postcss` 8.5.34 (2026-11-27).
   The lockfile was re-resolved with `--config.minimumReleaseAge=20160`. The other 96 versions are
   unchanged. Commit: lockfile re-resolve.

## Static analysis: companion (ruff, bandit)

- ruff 0.15.22 with the repo config: all checks pass. An extended pass (`S,B,SIM,PL,C90,TRY,PTH,BLE,ASYNC`)
  adds no new security findings beyond the bandit triage below and test fixtures.
- bandit: 7 LOW findings, all false positives after triage:

| Rule | Location | Triage |
|---|---|---|
| B404 | `companion/installer.py`, `companion/supervisor.py`, `build.py` | `subprocess` import. Not a finding by itself. |
| B603 | `companion/installer.py` | `argv` is built from constants and a `channel` value checked against an allowlist. No shell. The repo root is found from `__file__`, not the cwd. |
| B603 | `companion/supervisor.py` | `argv` is the engine command from the local `config.json` (`engine_argv`), which the user controls. No shell. |
| B603 | `build.py` | Build-time command list only. |
| B105 | `companion/token_store.py` | `DEVICE_TOKEN_ACCOUNT = "device-token"` is a keyring account name, not a secret. |

Manual review of the trust boundaries:
- `installer.py` and `build.py` extract no archives, so there is no path traversal from a download.
- `token_store.py`: the file fallback uses a 0700 directory and a 0600 file; the mode is set again after
  the write. `redact.py` filters secrets out of log records.
- `pairing.py` and `queue.py`: the 6-digit code is checked before it leaves the machine. Task IDs are
  URL-quoted before use in a path. Task records are parsed at the boundary.
- `relay.py` and `permissions.py`: the capability allowlist and kill switch are checked before any
  engine call. Approval answers are limited to `once` or `deny`.

## Static analysis: site

- No `dangerouslySetInnerHTML`, `eval`, `new Function` or `document.write` in `src/` or `e2e/`.
- Produced-file links are rendered only for https URLs (`safeFileUrl`). The return-path fix is item 2
  above.
- `src/lib/env.ts` refuses `sb_secret_` keys and `service_role` JWTs in the browser bundle, and an e2e
  check asserts that the built assets contain no secret key.

## Static analysis: supabase edge code (read only, outside this pass's write set)

- `_shared/service.ts` `serviceGet` interpolates a PostgREST path. Its callers in
  `ocade-companion-model/index.ts` pass a `deviceId` and a `userId`, both checked against a UUID regex.
  Request input does not reach the path unchecked.
- `supabase/security-review/functions.sql` contains 63 `CREATE FUNCTION` statements. Every one is
  `SECURITY DEFINER` and every one has `SET search_path` (63 of 63, counted per statement, with
  comment lines excluded).
  **Discrepancy:** `docs/security/supabase-rpc-review.md` says 64 SECURITY DEFINER functions. The
  snapshot file in this repo holds 63. Either one function is missing from the snapshot or the sibling
  count is wrong. The owner should reconcile it against production.

## Repo gate

`python3 scripts/check` (repo gate) was run in the worktree. Result: 23 checks, ok. Before the doc fix,
the only failure was `no-tmp`, caused by a literal temp-directory path in this doc; that path has been
removed. Code health: 0 blocking, 0 advisory.

## Test counts

- `apps/site`: `pnpm typecheck` (tsc 6.0.3) passes. `vitest run`: 5 files, 43 tests, all pass
  (was 40 before the new return-path cases). The Playwright e2e suite was not run.
- `apps/companion`: `pytest tests -q`: 85 passed (was 83 before the two relay regression tests).

## Other observations (not fixed)

- `apps/companion` has no lockfile (see above).
- `.github/workflows/osv-scanner.yml` scans only root-level lockfiles. `apps/site/pnpm-lock.yaml` is
  not covered. Adding `--lockfile=apps/site/pnpm-lock.yaml` would close that gap.
- The site lockfile is committed in this pass. Commit `aa0d3c40` had said the site installs without a
  lockfile on purpose. The owner may prefer to drop it again, but the audit needs it to be reproducible.
- Re-resolving the site lockfile needs `--config.minimumReleaseAge=20160` on the pnpm command line,
  because `--ignore-workspace` bypasses `pnpm-workspace.yaml`. Future resolves must pass it.

## Not run

- Playwright e2e in `apps/site`: not requested, and no browser binary is installed in the session.
- pip-audit resolved on Linux only. `keyring` and `pystray` pull platform-specific dependencies on
  Windows and macOS, which were not audited.
- `npm audit`: npm 10.9.9 cannot build an audit tree from this manifest. pnpm audit is the
  authoritative result for `apps/site`.

## Residual risk

- The GitHub Dependabot and code-scanning alerts were not readable (403). The counts above are local
  scans only.
- These counts are a snapshot on 2026-12-09. Re-run `pnpm audit` in `apps/site` (with
  `--config.minimumReleaseAge=20160` for any re-resolve) and `pip-audit` for `apps/companion` after any
  dependency change.
