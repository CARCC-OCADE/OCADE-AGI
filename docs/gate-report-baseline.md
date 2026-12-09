# Gate report baseline

Commit: `baf5e19529076650bf0009fac8c2b23b7d755333` (tip of `claude/cool-carson-2yhcaz`).
The worktree was fast-forwarded from `9f6242b8` to this commit before the run.
Nothing was pushed and no source files were changed.

## scripts/check

Result: **all 23 checks passed** (`scripts/check: 23 checks, ok`, exit 0).

| Check | Result | First failing line |
|---|---|---|
| footguns | pass | n/a |
| shebangs | pass | n/a |
| no-tmp | pass | n/a |
| detached-spawns | pass | n/a |
| install-root | pass | n/a |
| config-writers | pass | n/a |
| config-readers | pass | n/a |
| profile-create-entry | pass | n/a |
| tool-discovery | pass | n/a |
| packaged-imports | pass | n/a |
| os-marker-fakes | pass | n/a |
| agents-md | pass | n/a |
| shims | pass | n/a |
| case-collisions | pass | n/a |
| line-endings | pass | n/a |
| dockerfile-downloads | pass | n/a |
| lazy-deps | pass | n/a |
| profile-archives | pass | n/a |
| desktop-design-tokens | pass | n/a |
| backend-imports | pass | n/a |
| blob-size | pass | n/a |
| ruff | pass | n/a |
| health | pass | n/a (0 blocking, 0 advisory; 3 comment-allowed findings) |

## scripts/run_tests.sh tests/ci tests/ocade_cli/test_config*.py

Summary: **114 files, 1724 passed, 9 failed, 6 skipped**. Exit code 1. 7 of 114 files failed.

| File | Failed test(s) |
|---|---|
| tests/ci/test_canary_e2e.py | `test_artifacts_are_named_for_the_commit_under_test` |
| tests/ci/test_combined_check_jobs.py | `test_every_check_runs_whatever_an_earlier_check_did[repo-guards.yml-guards]` |
| tests/ci/test_commit_claim_trust_boundary.py | `test_commit_policy_runs_bundles_and_smoke_only_and_never_touches_release_or_sandbox` |
| tests/ci/test_plugin_validate_action.py | `test_external_validator_checkout_uses_requested_ref_and_preserves_caller` |
| tests/ci/test_stable_release_graph.py | `test_sandbox_image_ignores_canary_completions_of_stable_release` |
| tests/ci/test_prompt_surface.py | `test_committed_prompt_surface_is_current`, `test_render_ignores_workspaces_above_the_throwaway_home`, `test_render_is_unchanged_under_a_symlinked_temp_dir` |
| tests/ocade_cli/test_config.py | `TestEnsureOcadeHome::test_upgrades_pre_rewrite_default_soul_md` |

Per-file counts for `tests/ocade_cli/test_config.py`: 168 passed, 1 failed, 4 skipped.

## Failing checks

None. `scripts/check` is clean on this commit. The test failures above are the only red items in this baseline.
