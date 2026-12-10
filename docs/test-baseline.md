# Test baseline (red test ids)

Run: `scripts/run_tests.sh` on the files of `docs/test-classification.md` and `docs/gate-report-baseline.md`
plus all of `tests/ci`, on branch `claude/cool-carson-2yhcaz`, container Linux, Python 3.14, running as root.
Result: **78 files, 2003 passed, 19 failed, 21 skipped.** Three of the 19 were a stale
`tests/fixtures/prompt_surface/surfaces.json` (token counts only, after the rebrand) and were fixed by
regenerating it. **16 remain.** None is a regression from the work of this branch.

The other baseline items from `gate-report-baseline.md` (canary_e2e, combined_check_jobs, commit_claim,
plugin_validate_action, stable_release_graph, test_config upgrade_soul) pass in this run (`tests/ci` and
`tests/ocade_cli/test_config.py` were included).

| Test id | Cause | Class | Action |
|---|---|---|---|
| tests/ocade_cli/test_anon_challenge.py::TestWhatTheClientSends::test_the_exchange_reports_surface_version_and_the_browser_capability | code sends client name `ocade-agent`, test expects `ocade` | rebrand naming | owner decision (rebrand-residue) |
| tests/ocade_cli/test_backup.py::TestShouldExclude::test_excludes_ocade_agent | test and code disagree on the `ocade` / `ocade-agent` directory name | rebrand naming | owner decision |
| tests/ocade_cli/test_backup.py::TestIterBackupFiles::test_manual_and_automatic_paths_share_one_walk | same | rebrand naming | owner decision |
| tests/ocade_cli/test_backup.py::TestIterBackupFiles::test_skipped_dirs_collected_for_summary | same | rebrand naming | owner decision |
| tests/ocade_cli/test_backup.py::TestRoundTrip::test_backup_then_import | same | rebrand naming | owner decision |
| tests/ocade_cli/test_backup.py::TestPreUpdateBackup::test_backup_contents_match_full_backup | same | rebrand naming | owner decision |
| tests/e2e/core/upgrade/test_fresh_process_entrypoints.py::test_every_console_script_is_in_the_entrypoint_matrix | console script list changed by rebrand | rebrand naming | owner decision |
| tests/ocade_cli/test_import_keep_host.py::test_keep_host_keeps_the_backups_config_comments | model family name `Ocade-4` vs `Hermes-4` | rebrand, model family name | owner decision |
| tests/ocade_cli/test_model_catalog.py::TestFallbackChain::test_get_catalog_uses_fallback_chain | catalog host `ocade-agent.carcc.com` vs `ocade.carcc.com` | owner decision (catalog domain) | recorded, not chosen |
| tests/ocade_cli/test_model_catalog.py::TestManifestMatchesInRepoLists::test_in_repo_lists_match_manifest | same | owner decision (catalog domain) | recorded, not chosen |
| tests/gateway/test_slack.py::TestStandaloneSendUserDmResolution::test_channel_delivery_honors_unfurl_config | link label `Ocade` vs `OCADE` | rebrand naming | owner decision |
| tests/gateway/test_slack_block_kit_adapter.py::TestSendMessageBlocks::test_unfurl_config_suppresses_previews_without_changing_link_text | same | rebrand naming | owner decision |
| tests/gateway/test_webapp_listener.py::test_a_dual_stack_listener_takes_ipv4_too | `OSError: Address family not supported` (no IPv6 in this container) | environment | passes on hosts with IPv6 |
| tests/ocade_cli/test_gateway_migrate_backends_apply.py::test_running_turns_returns_none_when_marker_activity_is_unknown[unreadable] | file mode 000 is readable by root | environment (root) | passes as non-root |
| tests/ocade_cli/test_gateway_migrate_backends_apply.py::test_unknown_turn_activity_blocks_and_reports_unknown_in_text_and_null_in_json | same | environment (root) | passes as non-root |

(The 16th id, `tests/e2e/core/upgrade/test_fresh_process_entrypoints.py::test_every_shipped_module_imports_from_a_clean_first_party_graph`
and `tests/e2e/core/providers/test_catalog_oauth.py::test_carcc_inference_401_refreshes_rotates_and_retries`
from `test-classification.md` were not in this run's failed list; they pass here.)

## Fixed in this branch
- `tests/ci/test_prompt_surface.py` (3 ids): regenerated the committed snapshot; only token counts changed.
- `tests/ocade_cli/test_resolve_provider_legacy_nous.py` (new): red then green.
- `apps/site/e2e/layout-a11y.spec.ts`: the signed-in fixture used an invalid JWT signature, so every signed-in
  page showed the second-factor error screen and four tests failed; fixed.

## Reconciliation of the two older lists
`test-classification.md` (19 ids, cec3760d comparison) and `gate-report-baseline.md` (9 ids) overlap on no id.
Every id of both is either in the table above, passes now, or was fixed here.
