# Test failure classification: rebrand tree vs cec3760d

Branch `fix/test-failures-classify`, from `claude/cool-carson-2yhcaz` (9db274e8).
Base for comparison: cec3760d (each file run on the base worktree with `scripts/run_tests.sh <file> -q --tb=short`).

Status columns are for this branch after the fixes below. A test is PRE-EXISTING when the same test ID
(or its renamed counterpart) also fails on cec3760d. A test is REGRESSION-FIXED when it passes on
cec3760d and failed on the rebrand tree; the fix changed test code only, and no product code changed.

| File | Test | PASS/FAIL now | Classification | Commit SHA |
|---|---|---|---|---|
| tests/ocade_cli/test_anon_challenge.py | TestWhatTheClientSends::test_the_exchange_reports_surface_version_and_the_browser_capability | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_backup.py | TestShouldExclude::test_excludes_ocade_agent | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_backup.py | TestIterBackupFiles::test_manual_and_automatic_paths_share_one_walk | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_backup.py | TestIterBackupFiles::test_skipped_dirs_collected_for_summary | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_backup.py | TestRoundTrip::test_backup_then_import | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_backup.py | TestPreUpdateBackup::test_backup_contents_match_full_backup | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/e2e/core/providers/test_catalog_oauth.py | test_carcc_inference_401_refreshes_rotates_and_retries | FAIL | PRE-EXISTING | n/a (fails at cec3760d as test_nous_inference_401_refreshes_rotates_and_retries) |
| tests/e2e/core/upgrade/test_fresh_process_entrypoints.py | test_every_shipped_module_imports_from_a_clean_first_party_graph | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/e2e/core/upgrade/test_fresh_process_entrypoints.py | test_every_console_script_is_in_the_entrypoint_matrix | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_gateway_migrate_backends_apply.py | test_running_turns_returns_none_when_marker_activity_is_unknown[unreadable] | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_gateway_migrate_backends_apply.py | test_unknown_turn_activity_blocks_and_reports_unknown_in_text_and_null_in_json | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_import_keep_host.py | test_keep_host_replaces_the_agent_but_keeps_its_carcc_signin_and_platform_settings | PASS | REGRESSION-FIXED | af6fc5c6 |
| tests/ocade_cli/test_import_keep_host.py | test_plain_import_is_unchanged | PASS | REGRESSION-FIXED | af6fc5c6 |
| tests/ocade_cli/test_import_keep_host.py | test_keep_host_keeps_the_backups_config_comments | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_model_catalog.py | TestFallbackChain::test_get_catalog_uses_fallback_chain | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/ocade_cli/test_model_catalog.py | TestManifestMatchesInRepoLists::test_in_repo_lists_match_manifest | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/gateway/test_session_api.py | test_session_model_lock_endpoint_then_chat_reuses_persisted_lock_and_provider_credentials | PASS | REGRESSION-FIXED | de8b0907 |
| tests/gateway/test_slack.py | TestStandaloneSendUserDmResolution::test_channel_delivery_honors_unfurl_config | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/gateway/test_slack_block_kit_adapter.py | TestSendMessageBlocks::test_unfurl_config_suppresses_previews_without_changing_link_text | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |
| tests/gateway/test_webapp_listener.py | test_a_dual_stack_listener_takes_ipv4_too | FAIL | PRE-EXISTING | n/a (fails at cec3760d) |

## Fix details

- **af6fc5c6** (`tests/ocade_cli/test_import_keep_host.py`): the `homes` fixture wrote the source `.env` as
  `NOUS_API_KEY=SRC-CARCC`. The rebrand renamed the key to `CARCC_API_KEY` in code, workflows and proxy
  sources, and no code path reads `NOUS_API_KEY`, so the fixture now writes `CARCC_API_KEY`.
- **de8b0907** (`tests/gateway/test_session_api.py`): the final assertion expected `https://nous.example/v1`.
  The test's runtime stub builds the base URL as `f"https://{provider}.example/v1"`, and the locked provider
  is now `carcc`, so the assertion now expects `https://carcc.example/v1`.

## Notes

- `test_carcc_inference_401_refreshes_rotates_and_retries` is the rebrand rename of
  `test_nous_inference_401_refreshes_rotates_and_retries`. Both fail with the same `CatalogGap` (egress to
  `inference-api.nousresearch.com:443` is not allowed in this environment), so it is not a rebrand regression.
- `test_keep_host_keeps_the_backups_config_comments` fails on both trees at the model default check
  (`Ocade-4` vs `Hermes-4`, line 220). It is not fixed here.
- No test was skipped, deleted or weakened. `tests/fixtures/prompt_surface/` was not touched.
