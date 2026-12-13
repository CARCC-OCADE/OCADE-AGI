# Security Scanner Triage

Public-safe record of how scanner findings were dispositioned. Vulnerability
details that fall under SECURITY.md §3.1 are never recorded here; they go
through GitHub Security Advisories or security@carcc.com.

## Status

| Scanner | Inventory | Status |
|---|---|---|
| CodeQL, JavaScript/TypeScript | 200 open findings (117 high, 83 medium) from the initial upload | Not yet triaged per alert. Alert-level data was not available to the triage session (see Blockers). |
| CodeQL, Python | Pending at the time of the initial upload | Not triaged. |
| Gitleaks (full history) | Workflow in `.github/workflows/security.yml` | Not run in this session. |
| OSV-Scanner | Blocking on the inactive `chrono` maintenance advisory in the Rust lock | Accepted as a tracked maintenance item; no ignore rule added. See Dependency notes. |

## Blockers

- The GitHub token available to the triage session is rejected, and the
  code-scanning alerts endpoint returns 403 ("Resource not accessible by
  integration"). The alert list (rule, file, line, severity) could not be
  fetched.
- No CodeQL CLI or SARIF export is present in the repository or the session
  environment, and the CodeQL bundle cannot be downloaded through the egress
  proxy.

Because the findings cannot be mapped to rules, files or line numbers, no
alert is marked as a false positive in this file. A disposition is recorded
only when it can be tied to a specific alert ID and rule.

## Dispositions already documented in code

These are existing in-tree decisions. The first three were read against the
code they refer to; the fourth rests on `PROGRESS.md`. None is mapped to an
alert ID yet, which needs the alert export.

| Location | Rule family (from code comment) | Disposition | Reason |
|---|---|---|---|
| `apps/desktop/src/lib/markdown-preprocess.ts` (`hasCloseFenceLine`) | `js/incomplete-hostname-regexp` (dataflow) | False positive | The helper compares lines with string operations, so no input-derived value reaches a regular expression. |
| `agent/auxiliary_client.py` (vision auto-detect) | `py/clear-text-logging` | False positive | Only the provider name is logged; no credential or endpoint secret is written. |
| `ocade_cli/models.py` (credential fingerprint for model cache) | weak sensitive-data hashing | False positive | The digest is a cache key fingerprint, not password storage or a secret-bearing output. A collision causes a harmless cache miss. |
| Two native-Map dispatch findings (recorded in `PROGRESS.md`) | Not recorded in `PROGRESS.md` | False positive (per `PROGRESS.md`; not re-verified here) | Recorded as traced to trusted local closures. Rule and location to be confirmed against the alert export. |

## Dependency notes

- `chrono` (RUSTSEC-2026-0543) is an unmaintained-package advisory, not a
  patched CVE. It is present in the Rust lock but inactive in normal and
  build dependency trees. Removing it requires an upstream or migration change
  (`tauri-utils` / `serde_with` chain). It is tracked as a maintenance item and
  is not suppressed.
- Dependabot (`.github/dependabot.yml`) already runs weekly updates for
  GitHub Actions, uv, npm and Cargo. It stays in place.

## Next steps

1. Export the 200 JavaScript and Python CodeQL alerts (rule, path, line,
   severity, state) from a session with code-scanning read access.
2. For each alert: fix genuine issues with a regression test written first
   and proven failing on `main`; record false positives here with the rule,
   location and reason.
3. Replace the `chrono` disposition with a migration decision (owned outside
   this triage).
