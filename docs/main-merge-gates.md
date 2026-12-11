# Merge gates on `main`

Snapshot of what GitHub enforces on `CARCC-OCADE/OCADE-AGI` for the `main` branch, and which
workflows run on a push to `main`. Collected read-only with `gh api` GET calls and by parsing the
`on:` blocks of `.github/workflows/` at `origin/main` (commit `9f6242b8`).

## Repository

- Default branch: `main`
- Repository is public; the checking session had admin permission on the repo.

## Branch protection on `main`

| Setting | Value |
|---|---|
| Required status checks | Enabled, `strict: true` (branch must be up to date with `main` before merging) |
| Required check contexts | `All required checks pass (v3)`, `Scan lockfiles / osv-scan`, `Complete history secret scan`, `CodeQL (python)`, `CodeQL (javascript-typescript)` |
| Required pull request reviews | Enabled; `required_approving_review_count: 0`, `dismiss_stale_reviews: true`, `require_code_owner_reviews: false`, `require_last_push_approval: false` |
| Enforce for admins | Enabled |
| Push restrictions | Not enabled (API returns 404 "Push restrictions not enabled") |
| Required linear history | Enabled |
| Required conversation resolution | Enabled |
| Force pushes | Disallowed |
| Branch deletion | Disallowed |
| Required signatures | Not enabled |
| Lock branch | Not enabled |

### Direct push

The branch-protection configuration has pull request reviews required and admins enforced.
Under that configuration GitHub refuses direct pushes to `main`, including from admins, and
changes must arrive through a pull request. The approval count is 0, so a PR needs no approval
to merge, but it must still be a PR. This was inferred from the settings; no push was attempted.

## Rulesets

- Repository rulesets: none (`GET /repos/{owner}/{repo}/rulesets` returned an empty list).
- Effective branch rules for `main`: none (`GET /repos/{owner}/{repo}/rules/branches/main` returned `[]`).

## Required check: `All required checks pass (v3)`

Defined by the `all-checks-pass` job in `.github/workflows/ci.yaml`. It runs `if: always()` and
evaluates the results of these `needs`:

`detect`, `tests`, `tests-os`, `lint`, `js-tests`, `frontend-platforms`, `rust-tests`,
`remote-backends`, `catalog-tests`, `bootstrap-installer`, `e2e-desktop`, `e2e-desktop-core`,
`e2e-desktop-update`, `docs-site`, `repo-guards`.

The evaluation is delegated to `scripts/ci/required_results.py`. Its per-job logic was not reviewed
in this snapshot. OSV, the docker image build and the other workflows listed below are not in
this `needs` list.

The other four required contexts come from:

- `Scan lockfiles / osv-scan`: `.github/workflows/osv-scanner.yml` (reusable OSV-Scanner job)
- `Complete history secret scan`: `secrets` job in `.github/workflows/security.yml`
- `CodeQL (python)` and `CodeQL (javascript-typescript)`: `codeql` matrix job in `.github/workflows/security.yml`

## Workflows triggered by a push to `main`

Workflows marked "paths" run only when the push touches matching files.

| Workflow file | Name | Push trigger |
|---|---|---|
| `ci.yaml` | CI | `push` on `main`, all paths (includes the required aggregator) |
| `security.yml` | Security | `push` on `main`, all paths (secret scan and CodeQL) |
| `osv-scanner.yml` | OSV-Scanner | `push` on `main`, all paths |
| `docker.yml` | Docker Build, Test, and Publish | `push` on `main`, all paths |
| `nix.yml` | Nix flake check | `push` on `main`, all paths |
| `archive-inputs.yml` | Archive pinned PM inputs | `push` on `main`, paths |
| `deploy-site.yml` | Deploy Site | `push` on `main`, paths |
| `js-autofix.yml` | auto-fix lint issues & formatting | `push` on `main`, paths |
| `skills-index.yml` | Build Skills Index | `push` on `main`, paths |
| `termux-verify.yml` | Termux verification | `push` on `main`, paths |

Not triggered by a push to `main`: `live-providers.yml` (its push trigger is tags `v*` only).
The `wine2e*` workflows push only on their own `wine2e-*` branches.

Only `ci.yaml`, `security.yml` and `osv-scanner.yml` produce required contexts.

## Notes

- `.github/workflows/README.md` and `ci.yaml` both name the required check `All required checks pass (v3)`, and
  branch protection requires `(v3)`. The earlier note about a stale `(v2)` README no longer applies.
