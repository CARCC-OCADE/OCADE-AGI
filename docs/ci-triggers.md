# CI triggers and push-time publishing

Snapshot of the `on:` block of every workflow in `.github/workflows/`, taken on
branch `ci/companion-matrix-triggers` (base `claude/cool-carson-2yhcaz`). It lists
which workflows run on a push to `main` or to `claude/**`, and what each one
publishes. Re-check it when a trigger changes.

## Workflows that run on push to main or claude/**

| Workflow | Push filter | Main | claude/** | What it publishes |
|---|---|---|---|---|
| `ci.yaml` | `main` | yes | no | Nothing external. Calls the test, lint and e2e sub-workflows. The release lanes run only under `workflow_call` with `release: true`. |
| `docker.yml` | `main` | yes | no | **Docker image.** On main pushes where the `mode` job sets `build` (the change classifier's docker lane), the `publish` and `merge` jobs push per-arch images and the `:main` manifest to `carcc/ocade-agent` (environment `container-publish`). |
| `deploy-site.yml` | `main`, paths `website/**`, `skills/**`, `optional-skills/**`, `plugin-catalog/**` | yes | no | **Deploy.** `deploy-docs` publishes the docs site to GitHub Pages. `deploy-vercel` runs only on `release` or manual dispatch. |
| `archive-inputs.yml` | `main`, paths `pm/lock.json`, `pm/artifact-mirror.json`, `scripts/termux/runtime_libs.json` (as written in the workflow; this file does not exist, the tracked file is `pm/termux_runtime_libs.json`, so edits to it do not trigger the workflow), its script and workflow | yes | no | **Publish to external storage.** Uploads pinned PM inputs to a Cloudflare R2 bucket (environment `release-signing`). |
| `js-autofix.yml` | `main`, JS/TS and `package.json` paths | yes | no | **Git write.** The privileged apply job force-pushes to `bot/js-autofix` (`contents: write`). No release or deploy. |
| `skills-index.yml` | `main`, paths `scripts/build_skills_index.py` and itself | yes | no | Builds the skills index. The `trigger-deploy` job runs only on schedule or dispatch, so a main push does not deploy. |
| `termux-verify.yml` | `main`, paths `scripts/termux/**`, `pm/**`, termux tests | yes | no | Nothing. Reads R2 credentials (environment `release-signing`) to verify the bionic runtime. |
| `nix.yml` | `main` | yes | no | Nothing. No cachix push step. |
| `security.yml` | `main` | yes | no | Security scan results to code scanning (`security-events: write`). |
| `osv-scanner.yml` | `main` | yes | no | Vulnerability results to code scanning (`security-events: write`). |
| `companion-matrix.yml` | `claude/**` | no | yes | Nothing external. Uploads `apps/companion/dist` as a 7-day Actions artifact. |

`live-providers.yml` triggers on push to tags only, so it runs for neither
`main` nor `claude/**`.

Chained runs that follow a push-triggered run:

- `docs-search-monitor.yml` runs on completion of `Deploy Site`, so it follows
  every main deploy.
- `ci-review-comment.yml` runs when `CI` starts and comments on PRs.

## Flags: publishes on push to main

- **Docker image** on main pushes that the docker lane classifies as affecting the image: `docker.yml` (`publish` and `merge`).
- **Deploy** on main pushes that touch docs paths: `deploy-site.yml` (`deploy-docs`, GitHub Pages).
- **External publish** on main pushes that touch PM pins: `archive-inputs.yml` (R2).
- **No GitHub release** is created on a push to main. The release workflows are
  dispatch, schedule or `workflow_call` only: `stable-release.yml`, `canary-release.yml`,
  `desktop-bundled-release.yml`, `bootstrap-installer-build.yml`, and
  `stable-release-publication.yml` (`workflow_run` of `Stable Release`).

## Workflows without a push trigger

These run only on pull request, schedule, dispatch or `workflow_call`, so a
push to `main` or `claude/**` does not start them directly: `canary-e2e`,
`canary-release`, `bootstrap-installer`, `bootstrap-installer-build`,
`catalog-*`, `ci-review-comment`, `desktop-*`, `docs-site-checks`,
`e2e-desktop*`, `frontend-platforms`, `install-e2e*`, `js-tests`, `label-rerun`,
`lint`, `pm-bundle`, `plugin-catalog-ci`, `remote-backends`, `repo-guards`,
`rust-tests`, `sandbox-image` (no push; release-gated via `workflow_run`),
`stable-release*`, `tests`, `tests-os`, `windows-bundle-sdk`.

Three Windows e2e workflows have push filters, but only on their own branch
namespaces, which do not match `main` or `claude/**`: `windows-venv-e2e.yml`
(`wine2e/**`), `windows-install-update-e2e.yml` (`wine2e-install/**`) and
`windows-desktop-attach-e2e.yml` (`wine2e-desktop/**`).

Notes:

- `companion-matrix.yml` now also runs on `pull_request`, so a PR from a
  `claude/**` branch runs it twice (once for `push`, once for `pull_request`).
