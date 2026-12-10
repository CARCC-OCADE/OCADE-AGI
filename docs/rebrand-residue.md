# Rebrand residue: what is kept, and why

Companion to `docs/rebrand-audit.md`. This file lists every verification-grep match that is
intentionally left after the rename pass, the reason for each, and the decisions the owner
must make. The grep commands are the ones in audit section 7.

Scope of the pass: the Nous Portal is renamed to CARCC (not deleted); `hermes` first-party
identifiers are renamed to OCADE; the third-party `plugin-catalog` entries whose repo is a
hermes or NousResearch repository are deleted. `apps/site`, `apps/companion` and `supabase/`
are excluded.

## Final verification (base `9db274e8`)

This section is the record of the final run of the audit section 7 greps on the base commit
`9db274e8` (branch `claude/cool-carson-2yhcaz`). No file was renamed in this run.

Every grep is the section 7 command with one more pathspec, `':!docs/rebrand-residue.md'`,
because this file quotes the patterns and would otherwise count itself. Use the right-hand
column for current numbers.

| Grep | As written at `9db274e8` | Excluding this file (use these) |
|---|---|---|
| Nous (a)+(b), section 7 command 1 | 1,453 lines / 438 files | 1,419 lines / 437 files |
| Hermes (a)+(b), after the model-id allowlist, section 7 command 2 | 319 lines / 230 files | 306 lines / 229 files |
| Env names `NOUS_` / `HERMES_`, section 7 command 3 | 36 lines / 12 files | 31 lines / 11 files |
| Paths, section 7 command 4 | 0 | 0 |
| Model-family check `OCADE 3/4`, not a section 7 grep (see M1) | n/a | 30 lines / 22 files |

Reading the counts:
- Each line of a grep's output goes to exactly one category. The first matching rule wins, in
  the order of the table below. Category file counts overlap, so they do not sum to the grep's
  file count.
- The "owner decision" column is yes for 12 of the 22 categories.
- The section 7 greps cannot see over-renames, because they search for the old word. M1 was
  found by a separate search for the new model-family spelling.

### Residue categories

Counts are lines / files, excluding this file. "Pattern" means the section 7 command for that
grep, plus the filter named in the row, applied to the output (the `file:line:` prefix is not
part of the match).

**Nous grep (N)**

| ID | Category | Count | File list or pattern | Owner decision | Reason |
|---|---|---|---|---|---|
| N1 | Substring false positives: `synchronous`, `asynchronous` | 68 / 23 | The line's only `nous` text is inside `synchronous` or `asynchronous`: delete `[Aa]?synchronous` and no `nous` is left. Examples: `sqlite_support.py`, `tests/persistence_sqlite/core/test_state_synchronous_pragma.py`, `tests/agent/test_auxiliary_client.py`. | no | Not Portal text. The rename uses word boundaries. |
| N2 | `nousresearch` hosts, GitHub org, and URLs (includes the `misaki` pin) | 540 / 242 | Filter `grep -i nousresearch` (rows N1 excluded). Largest: `tests/tools/test_managed_tool_gateway.py` (16), `tests/ocade_cli/test_auth_carcc_provider.py` (14), `apps/desktop/src/app/settings/billing/use-billing-state.test.ts` (13). | yes (decision 2) | The hosts still resolve to the live Portal. The `*.carcc.com` mirrors are not verified (an HTTPS probe fails), so the strings stay. |
| N3 | npm scope `@nous-research/*` and its imports | 306 / 67 | Filter `grep -i nous-research` (rows N1 and N2 excluded). Largest: `web/src/plugins/registry.ts`, `web/src/pages/*.tsx`. | yes (audit section 8, item 4) | `@nous-research/ui` and `@nous-research/image-size` are design-system and image packages. Replace or keep them. Lockfiles are excluded from the grep. |
| N4 | "Nous Research" brand phrase | 42 / 33 | Filter `grep -i 'Nous Research'` (rows N1 to N3 excluded). 16 `locales/*.yaml` files (not only `fr.yaml`); `ocade_cli/model_switch.py`; `agent/agent_init.py:1919`; `apps/desktop/electron/main.ts` (2); `ocade_cli/default_soul.py` (legacy SOUL text); `plugins/model-providers/carcc/__init__.py`; `docs/licence-inventory.md` (7); `docs/licence-proprietary-draft.md` (2); attribution LICENSE files `apps/desktop/src/plugins/ocade-bots/LICENSE`, `skills/productivity/microsoft-office/LICENSE`, `skills/productivity/pdf/LICENSE`. | yes (decisions 4 and 8) | Two kinds: attribution (keep, and LICENSE files must not change) and the model-family line that the rename pass mangled (see M1, which overlaps these 16 locale lines). |
| N5 | `NOUS_` env names (mirror to `CARCC_*`) | 21 / 9 | Filter `NOUS_` (case-sensitive; rows N1 to N4 excluded). `ocade_cli/config_migrations.py`, `ocade_cli/env_loader.py`, `ocade_cli/web_routers/status.py`, `scripts/code_health/identifier_renames.py`, `tests/scripts/test_code_health.py`, `tests/ocade_cli/test_legacy_persisted_names_migration.py`, `tests/ocade_cli/test_import_keep_host.py`, `tests/ocade_cli/test_shared_metrics_hosting.py`, `plugin-catalog/kfchow-llm-value-router.yaml`. | yes (decision 6) | The mirror is the only path for the launch process. Per-profile `.env` readers, Electron `portal-session.ts` and `docker/stage2-hook.sh` do not use it. |
| N6 | `nous_` identifiers: legacy stores, config keys, hosting enum, claims | 39 / 15 | Filter `nous_` (case-sensitive; rows N1 to N5 excluded). Includes `ocade_cli/auth.py`, `auth_carcc.py`, `auth_store_read.py`, `backup_restore.py`, `carcc_account.py`, `providers.py`, `web_routers/oauth.py`, `observability/shared_metrics_contract.py`, `observability/shared_metrics_install.py`, the `ocade.shared_metrics.v4` schema, `website/docs/developer-guide/relay-shared-metrics.md`, and tests. | yes (decisions 5 and 9) | Persisted keys (`nous_auth.json`, `systems.nous_portal`) and the hosting value `nous_cloud` are defined by an on-disk format or the server. Renaming them needs a migration and a server change. |
| N7 | camelCase identifiers (`nousX`, `XNous`) | 4 / 3 | Filter `nous[A-Z]\|[a-z0-9]Nous\|Nous[A-Z]` (rows N1 to N6 excluded). `tests/gateway/relay/test_relay_link.py` (2, Telegram fixture `@NousOcadeBot`), `scripts/code_health/identifier_renames.py:5`, `tests/scripts/test_code_health.py:312`. | no | Test fixtures and the rename tool's own examples. |
| N8 | Model ids `nous/welcome`, `nous/hermes-*` | 118 / 51 | Filter `nous/` (rows N1 to N7 excluded). | no | Served by the live Portal API. They must not change (see "Kept on purpose"). |
| N9 | `x-nous-*` HTTP header names | 195 / 25 | Filter `x-nous-` (rows N1 to N8 excluded). Includes `agent/credits_tracker.py` and its tests, and `skills/productivity/google-workspace/scripts/gws_bridge.py:50,54`. | yes (decision 9) | The Portal defines the header names. A rename needs the server to ship the same change; see "Server-defined and persisted names" below. |
| N10 | Legacy read paths and migrations | 40 / 5 | Filter `legacy\|migrat` in the line or path (rows N1 to N9 excluded). `ocade_cli/config_migrations.py` (13), `tests/ocade_cli/test_legacy_persisted_names_migration.py` (18), `apps/desktop/src/themes/legacy-persisted-theme.test.ts` (7), `ocade_cli/providers.py` (1), `tests/ocade_cli/test_config_retired_key_migrations.py` (1). | no | These read the old names on purpose and are pinned by tests. The policy question is decision 5. |
| N11 | Other bare `nous` tokens | 46 / 20 | Pattern `(^\|[^A-Za-z])nous([^A-Za-z]\|$)` (case-insensitive; rows N1 to N10 excluded). Test and eval fixture hosts (`nous.test`, `nous.example`, `tek@nous.test`) in `tests/chronos_fixtures.py`, `tests/agent/`, `tests/ocade_cli/test_model_picker_usage.py`, `evals/`; retired skin and accent names in `apps/desktop/src/themes/accents.ts`, `presets.ts`; the `--nous` CLI alias in `ocade_cli/subcommands/debug.py:55`; third-party image URLs in `plugin-catalog/ship-reel.yaml`; `nous-hermes-3` model names in docs and tests. | no | Fixtures, retired-name aliases, and third-party text. Checked line by line. |

**Hermes grep (H)**

| ID | Category | Count | File list or pattern | Owner decision | Reason |
|---|---|---|---|---|---|
| H1 | Third-party `plugin-catalog` entries with Hermes wording | 281 / 216 | Section 7 command 2, filtered to `^plugin-catalog/`. (Six more Nous lines in four of these catalog files are counted under N.) | yes (decision 3) | Their `repo:` is third-party. `git grep 'repo:.*hermes' -- plugin-catalog` returns 0, so no entry points at a hermes repo. Kept unchanged so third-party text is not relabelled. Keep, rewrite, or delete is an owner call. |
| H2a | `hermes_*` identifier in a doc anchor | 1 / 1 | `ocade_state.py:30` | yes (decisions 1 and 9) | The link `#hermes_state-deprecated-use-the-storage-interface` no longer matches the heading in `website/docs/developer-guide/plugins/index.md:316`, which now reads `ocade_state` deprecated. The link is broken on this base. |
| H2b | Telegram bot and model-id fixtures, and a fixture rename pair | 13 / 6 | `tests/gateway/test_telegram_mention_boundaries.py:106`, `tests/gateway/test_telegram_rich_messages.py:1005,1014`, `tests/ocade_cli/test_telegram_managed_bot.py` (6 lines), `tests/ocade_cli/test_web_server.py:1282,1283`, `tests/ocade_cli/test_carcc_ocade_non_agentic.py:32` (`hermes_4_70b`), `tests/scripts/test_code_health.py:313` (`hermes_cli.nous_account`). | no | Bot usernames, model ids and rename examples are fixtures. The `ocade_*` collision applies to identifiers, not to these strings. |
| H3 | `hermes-*` names: OAuth client id and sandbox mirror host | 2 / 2 | `ocade_cli/auth_constants.py:60` (`DEFAULT_CARCC_CLIENT_ID = "hermes-cli"`), `scripts/sandbox/generate-e2e-matrix.mjs:144` (`hermes.carcc.com`). | yes (decision 2) | The client id is registered on the server, so it changes only with the server. The `hermes.carcc.com` mirror is not verified. |
| H4a | Licence and attribution docs | 5 / 1 | `docs/licence-inventory.md` lines 7, 31, 133, 142, 159 | no | Records the inherited attribution, for example the MIT holder "Hermes Achievements contributors". Keep. The file is outside `legal/` but is a licence record. |
| H4b | French brand line still saying "Hermes" for the model family | 1 / 1 | `locales/fr.yaml:6885` | yes (decisions 4 and 8) | The other 15 locales now say OCADE for this line (see M1). Fix it with the same decision. |
| H4c | Rename tool and a fixture hostname | 3 / 2 | `scripts/code_health/identifier_renames.py:17` (the rename map), `tests/skills/test_cloudflare_temporary_deploy_skill.py:113,123` (`hermes-temp-hello.serene-temple.workers.dev`) | no | The map is the tool's data. The hostname is a fixture. |

**Env grep (E)**

| ID | Category | Count | File list or pattern | Owner decision | Reason |
|---|---|---|---|---|---|
| E1 | `NOUS_*` / `HERMES_*` env names | 21 / 10 | Section 7 command 3, excluding E2. Same files as N5, plus `tests/tools/test_stage2_hook_carcc_routing_env.py` (line 100, `NOUS_INFERENCE_BASE_URL`). The Nous classifier files that line under N2, which is why N5 has 9 files. | yes (decision 6) | Same as N5. |
| E2 | `SYNCHRONOUS_*` substring false positives | 10 / 2 | `sqlite_support.py` (9), `tests/ocade_cli/test_legacy_persisted_names_migration.py` (1). | no | Substring false positive, as N1. |

**Paths and model family**

| ID | Category | Count | File list or pattern | Owner decision | Reason |
|---|---|---|---|---|---|
| P1 | File paths containing a `nous` or `hermes` segment | 0 | `git ls-files \| grep -iE '(^\|[_./-])(nous\|hermes)([_./-]\|$)'` | no | No path residue. |
| M1 | Model-family mis-rename: "Hermes 3 & 4" / "Hermes-4-70B" shown as "OCADE 3 & 4" / "OCADE 4". Not found by any section 7 grep. | 30 / 22 | `git grep -nIE 'OCADE ?[34]( \|&\|\b\|-)\|OCADE [34]/\|OCADE 4 405B' -- . ':!legal/upstream' ':!*.lock' ':!*lock.yaml' ':!*lock.json' ':!docs/rebrand-residue.md'`. Includes `agent/agent_init.py:1910,1919`, `ocade_cli/model_switch.py` (4 lines), the 16 `locales/*.yaml` `ocade_models_not_agentic` lines, `tests/ocade_cli/test_carcc_ocade_non_agentic.py:41`, `website/docs/integrations/carcc-portal.md` (75 to 79) and its zh-Hans copy, `optional-skills/security/godmode/references/jailbreak-templates.md:78`. | yes (decision 8) | The product model family was renamed as if it were the company name. Overlaps N4. The French line (H4b) still says Hermes, so the locales now disagree. No fix in this run (no renames in this task). |

Category count: 22 (11 Nous, 7 Hermes, 2 env, 1 paths, 1 model-family). Owner decision yes: 12
(N2, N3, N4, N5, N6, N9, H1, H2a, H3, H4b, E1, M1). Owner decision no: 10.

### Comparison with the figures previously in this file

| Previous figure | Measured at `9db274e8` | Note |
|---|---|---|
| `nousresearch.com` host strings, "about 875 lines" | 540 lines / 242 files (548 lines as written) | Not reproducible with the section 7 pathspec. The number is replaced. |
| Third-party plugin-catalog, "237 files kept, 281 lines" | 281 Hermes lines in 216 files; 218 files including the 6 Nous lines | The line count matches. The file count does not. |
| `hermes_agent` (229 files), `hermes_state` (156) | `hermes_agent` in 2 files (this file and `plugin-catalog/reme.yaml`); `hermes_state` in 1 line (`ocade_state.py:30`) | These were audit-baseline counts, not residue counts. |
| "Nine `hermes_*` identifiers" | The nine are present. Two more are fixtures: `hermes_4_70b` and `hermes_cli.nous_account` (H2b). | Table kept as is. |
| "Company name Nous Research: `locales/fr.yaml:6885`" | 42 lines / 33 files. 16 locale YAMLs, not only `fr.yaml`. | Under-recorded. Now N4 and M1. |
| Model-family lines | Not previously recorded. 30 lines / 22 files, "OCADE 3/4". | New finding, M1. |

## Kept on purpose

| Item | Where | Reason |
|---|---|---|
| Inherited licence and copyright | `legal/upstream/` (LICENSE.MIT "Nous Research") | Upstream attribution. Keep until the inherited components are removed. |
| French pronoun "nous" | `locales/fr.yaml`, `apps/desktop/src/i18n/fr*.ts`, `intro-fr.ts`, `redesign/fr.ts` (3 lines: "nous ferons", "nous en examinerons", "où nous en étions") | Lowercase pronoun ("we"), not an identifier. These paths are excluded from the grep, so they are not in the counts above. |
| Company name "Nous Research" | LICENSE files, `docs/licence-*.md`, attribution, and the locale and code lines in N4 | Company, not the Portal. Lines in N4 that are not attribution are decision 8 (M1). |
| Attribution maps | `scripts/releases/authors.py`, `authors_legacy.py` | GitHub handles such as `annguyenNous` are identities, not names. Excluded from the rename. |
| `PYTHONNOUSERSITE` | Python environment variable | CPython name. |
| `synchronous` / `asynchronous` / `SYNCHRONOUS_*` | `sqlite_support.py` and tests | Substring false positives (N1, E2). The rename uses word boundaries. |
| `nousresearch.com` host strings | 540 lines in 242 files (N2) | Live hosts the Portal and provider catalogue still resolve to. The owner rule: keep the `*.nousresearch.com` string when a `*.carcc.com` replacement is not verified. See owner decision 2. |
| `nous/welcome` and `nous/hermes-*` model ids | Provider model catalogue, tests (N8) | Model ids served by the live Portal API. Must not change. |
| `hermes-*` and `Hermes-*` model ids, `Hermes-4.5`, `hermes_4_70b`, `carcc/hermes-*`, `Carcc/Hermes-4-70B` | Provider catalogues and tests | Upstream model ids (audit section 2d). |
| `DEFAULT_CARCC_CLIENT_ID = "hermes-cli"` | `ocade_cli/auth_constants.py:60` (H3) | OAuth client id registered on the Nous/CARCC server. Changing it needs the server side. |
| `hermes-assets`, `hermes-sandbox` (image `carcc/hermes-sandbox`), `hermes-parser`, `hermes-estree` | `pm/`, `docker/`, `pnpm-lock.yaml` | Live asset host, published image, and unrelated Meta npm packages. Excluded by the model-id allowlist or outside the grep scope. |
| `hermes.*` and `*.nous.test`, `*.nous.example`, `*.invalid`, `hermes.lan` | Test fixtures (N11, H2b, H4c) | Non-resolving fixture hosts (audit section 2d). |
| `hermes.carcc.com` | `scripts/sandbox/generate-e2e-matrix.mjs:144` (comment, H3) | Mirror host not verified. See owner decision 2. |
| Nine `hermes_*` identifiers whose `ocade_*` form already exists | `hermes_agent` (2 files), `hermes_state` (1 line, H2a), `hermes_bot`, `hermes_plugin`, `hermes_provider`, `hermes_ops`, `hermes_hypruse`, `hermes_pair_restart_fails_bot`, `hermes_abcdefghijklmnop_bot` | The owner rule: stop on a token whose `ocade_` form exists. See owner decision 1. |
| Telegram bot names in tests | `@hermes_bot`, `OcadeSetupBot/hermes_*`, `t.me/NousOcadeBot` (H2b, N7) | Bot username fixtures. |
| Legacy read paths | `ocade_cli/providers.py` (`nous` to `carcc`), `ocade_cli/config_migrations.py` (step 57), `ocade_cli/auth.py` (`_migrate_legacy_nous_auth_keys`), `ocade_cli/auth_carcc.py` (`LEGACY_CARCC_SHARED_STORE_FILENAME = "nous_auth.json"`), `ocade_cli/env_loader.py` (`NOUS_*` mirror), desktop `RETIRED_SKINS` and `resolveAccentPick` (N10) | These read the old names on purpose. Tests: `tests/ocade_cli/test_legacy_persisted_names_migration.py`, `apps/desktop/src/themes/legacy-persisted-theme.test.ts`. |
| Third-party plugin-catalog entries (218 files, 287 lines) | `plugin-catalog/*.yaml` (H1, and six N-lines) | Their `repo:` is not a hermes or NousResearch repo, so the owner rule does not delete them. They are excluded from the rename so third-party text is not relabelled. See owner decision 3. |
| `misaki` git pin | `pyproject.toml` (`NousResearch/misaki.git`), `uv.lock` | Audit section 8 item 5. Residual (N2). |
| `@nous-research/ui`, `@nous-research/image-size` | `web/package.json`, `website/package.json`, lockfiles | Audit section 8 item 4 (N3). Lockfiles are not edited. |
| `pm/artifact-mirror.json` origin `hermes-assets.nousresearch.com` | `pm/artifact-mirror.json` | Audit section 8 item 7. |
| `NousResearch/*` GitHub owner | Docs, plugin links | Upstream repository owner. |

## Owner decisions

1. **hermes_* collisions.** Nine tokens were not renamed because the `ocade_*` form already
   exists, so the rename would merge two different things. Decide per token whether the
   existing `ocade_*` name keeps its meaning and the Hermes one is renamed under a new name.
2. **carcc hosts.** `*.carcc.com` resolves only because the zone is wildcarded, so DNS
   proves nothing. An HTTPS probe of `https://inference-api.carcc.com/v1/models` returned no
   connection, while `https://inference-api.nousresearch.com/v1/models` returned 200. Every
   provider host therefore stays on `*.nousresearch.com`. The `carcc` mirrors are
   `inference-api`, `inference`, `config-config`, `welcome-api` and `hermes`. Switch a host
   only after it serves the same API.
3. **plugin-catalog text.** 216 third-party entries with Hermes wording (281 lines, H1)
   stay. Decide whether to keep, rewrite or delete them.
4. **"Nous Research" company and French brand text.** Attribution is kept. The brand line
   in the 16 locale YAMLs and in the code (N4) needs a decision with decision 8. The other
   French brand lines now read "CARCC" and need a translator pass because the grammar of
   French brand sentences changed.
5. **Persisted-state mapping.** The legacy provider id `nous` maps to `carcc`, not to `auto`,
   as instructed. The owner should confirm that users on an old Portal login keep their
   session after migration (`auth.json` key move, `nous_auth.json` read fallback).
6. **Environment names.** `NOUS_*` env names are read through a mirror to `CARCC_*` names
   (`.env` and shell exports). Remove the mirror in the release after this one (N5, E1).
7. **`pm/artifact-mirror.json` origin** still points at the Nous asset host (audit item 7).
8. **Model-family name (M1).** "Hermes 3 & 4" / "Hermes-4-70B" was renamed to "OCADE 3 & 4" /
   "OCADE 4" in 22 files, including `agent/agent_init.py`, `ocade_cli/model_switch.py`, the
   16 locale YAMLs, and the carcc-portal integration page. `locales/fr.yaml:6885` still says
   Hermes. Decide the display name for this model family (Hermes, OCADE or CARCC) and apply it
   in every file in one change.
9. **Broken anchor and wire names (H2a, N6, N9).** `ocade_state.py:30` links to a heading
   anchor that the rename changed, so the link is broken. Decide the new anchor and whether the
   wire and on-disk `x-nous-*` and `nous_*` names are renamed on the Portal side first.

## Secrets and settings the owner must change in GitHub

- Repository secret `LIVE_NOUS_API_KEY` is now referenced as `LIVE_CARCC_API_KEY` in
  `.github/workflows/live-providers.yml`. Create the secret `LIVE_CARCC_API_KEY` (same value,
  or a CARCC key) under Settings, Secrets and variables, Actions, then delete the old one. The
  gate step skips the canaries only when no `LIVE_*` provider secret is set at all, so until
  the new secret exists the CARCC canary is simply not run.
- The workflow `env:` blocks (`CARCC_API_KEY: ""`) are empty values, not secrets. No action.

## Required approval (not done in this pass)

- `tests/fixtures/prompt_surface/surfaces.json` is stale on base as well (90 diff lines against
  `scripts/ci/prompt_surface.py render`). The renders of base and rebrand are identical, so this
  pass does not change the stock prompt or `tools[]`. Regenerating the snapshot needs ocade-core
  approval; it was not regenerated here. This verification run did not touch it.

## Server-defined and persisted names kept on the Nous wire (review pass)

Reverted to the base spelling because the Portal or an on-disk format defines them:
- Response headers `x-nous-credits-*`, `x-nous-tool-pool-*`, `x-nous-refresh-token` (agent/credits_tracker.py and the header readers and fixtures; N9).
- JWT claim `nous_client` (ocade_cli/carcc_account.py).
- Hosting enum `nous_cloud` in the shared-metrics schema, contract, install snapshot, and the `OCADE_HOSTING` value.
- Legacy auth.json `systems` key `nous_portal` (auth.py, backup_restore.py, web_routers/oauth.py).

Persisted values migrated by config step 57: the `nous:` section, `providers.nous`, every `provider:` value, and the `ocade tools` selections `web.backend`, `web.search_backend`, `web.extract_backend`, `browser.cloud_provider`, and `image_gen|video_gen|tts|stt` provider/backend/cloud_provider.

Breaking changes to record:
- CLI flag `ocade debug share --nous` is now `--carcc`; `--nous` is kept as an alias.
- RPC method `diagnostics.share_nous` is now `diagnostics.share_carcc`. Desktop and backend must ship together.
- Gateway RPC and JSON fields renamed with the contract regeneration (`needs_nous_auth`, `search_via_nous`, `nous_route`, and similar). Mixed-version desktop and backend will not match.
- Env mirror (`NOUS_*` to `CARCC_*`) covers only the launch process. Per-profile `.env` readers, Electron `portal-session.ts` and `docker/stage2-hook.sh` do not use it (owner decision 6).

Fixes found in review: model-ID matcher for hermes-3/4 restored; default SOUL legacy text restored to "Nous Research" so existing SOUL.md files upgrade; French pronoun "Nous avons" restored in fr_onboarding.ts.

Open at this commit: `scripts/check` ruff passes; code-health ratchet reports renamed-identifier debt (BLE001, PLC0415, S110, HX002, HX016) that the line-text fingerprint counts as new; `auth.py` offset by moving two helpers to auth_store_read.py. Desktop typecheck passes (apps/desktop tsconfig.json); electron, e2e, web, and ui-tui typecheck status is in the final report.

## CLI and TUI scoped pass (`ocade_cli/`, `cli.py`, `ui-tui/`, `tui_gateway/`)

Branch `feat/rebrand-cli-tui`, base `723e7706`. The counts in the sections above were taken at `9db274e8` and do not apply to this base.

No source file was renamed in this pass. Every in-scope hit is a server-defined or persisted name, a model id, a host, a legacy read path, a historical comment, an attribution, or an owner decision. A word-boundary rename would change a wire contract, an on-disk key or a served id. The pass is docs-only, so no tests were run. `tests/fixtures/prompt_surface/` was not touched; its approval note is under "Required approval" above.

### Section 7 greps, scoped

Pathspec `ocade_cli cli.py ui-tui tui_gateway`, with the section 7 excludes and both rebrand docs excluded.

| Grep | Lines | Files |
|---|---:|---:|
| Nous, command 1, as written | 118 | 47 |
| Nous, command 1 minus `synchronous` / `asynchronous` (3 lines) | 115 | 46 |
| Hermes, command 2, as written | 6 | 5 |
| Hermes, command 2 after its allowlist | 1 | 1 |
| Env names, command 3 (includes one `SYNCHRONOUS_` comment) | 11 | 5 |
| Paths, command 4 | 0 | 0 |

Substring context: 258 case-insensitive `nous` lines in scope. 138 are `synchronous` / `asynchronous`, and 2 are `PYTHONNOUSERSITE` (one line has both). That leaves 119. 118 match command 1, and the 119th is the gap below.

Gap in command 1: it matches `Nous Research` but not capitalised `Nous Portal`. In scope, one line matches no other token: `ocade_cli/config_migrations.py:1103` (a historical comment). The other six `Nous Portal` lines are caught by other tokens. Add `Nous Portal` to the audit's command 1.

### Residue in scope, by ID (command 1, 115 lines)

| ID | Lines | Where | Decision |
|---|---:|---|---|
| N8 | 24 | `nous/welcome` model id: `anon_auth.py`, `auth_carcc.py`, `config_defaults.py`, `model_switch.py`, `model_switch_providers.py`, `runtime_readiness.py`, `setup_quick.py`, `welcome_trial.py`, `cli_commands_mixin.py`, `tui_gateway/methods_config.py`, `tui_gateway/model_switch.py` | Kept. The live Portal serves the id. |
| N9 | 4 | `x-nous-model-switch` (`anon_auth.py:795,798,920`), `x-nous-refresh-token` (`auth_carcc.py:824`) | Kept. Server-defined header (decision 9). |
| N2 | 39 | `nousresearch.com` hosts and URLs in `ocade_cli/` and `ui-tui/` (fixtures and one comment in `ui-tui`: `scripts/billing-fixtures.tsx` 68 and 121, `src/__tests__/subscriptionCommand.test.ts:22`, `subscriptionOverlay.test.tsx:121`, `src/app/slash/commands/subscription.ts:27`) | Kept. Decision 2. |
| N5 / N6 | 10 | `NOUS_*` env names read by the launch mirror (`env_loader.py` 665, 667, 672, 681; `backup.py:860`; `backup_keep_host.py:146`; `config_migrations.py` 882, 913) and the constant `_NOUS_CLOUD_HOSTING` (`web_routers/status.py:547,560`) | Kept. Decision 6 (env) and decision 9 (constant). |
| N3 | 1 | `ocade_cli/dashboard_auth/login_page.py:6`, `@nous-research/ui` | Kept. Decision 4. |
| N4 | 3 | "Nous Research" brand: `ocade_cli/default_soul.py:44` (legacy SOUL text, restored in the review pass so existing `SOUL.md` files upgrade), `ocade_cli/model_switch.py:103,108` (also M1) | Kept. Decisions 4 and 8. |
| N6 | 13 | `nous_` identifiers and values: `auth.py:37,753,758` (`systems["nous_portal"]`, `migrate_legacy_nous_auth_keys`), `auth_carcc.py:438` (`nous_auth.json`), `auth_store_read.py:31`, `backup_restore.py:151`, `carcc_account.py:642` (`nous_client` JWT claim), `observability/schemas/ocade.shared_metrics.v4.schema.json:1253`, `observability/shared_metrics_contract.py:369`, `observability/shared_metrics_install.py:202` (`nous_cloud`), `providers.py:216,230`, `web_routers/oauth.py:332` | Kept. Persisted or wire names. Decisions 5 and 9. |
| N10 / N11 | 21 | Bare `nous` in legacy read paths and history: `auth_store_read.py:32,36,37,38`, `config_migrations.py` 870–918 (13 lines, step 57), `providers.py:218,226,229`, `subcommands/debug.py:55` (`--nous` alias) | Kept. Pinned by `tests/ocade_cli/test_legacy_persisted_names_migration.py`. |

Total: 24 + 4 + 39 + 10 + 1 + 3 + 13 + 21 = 115.

M1 (model family, decision 8): `ocade_cli/model_switch.py:103,108,130,135`, 4 lines in 1 file. Lines 130 and 135 are "CARCC OCADE 3/4" in code, and 103 and 108 are also counted in N4. Not changed in this pass, because the display name is an owner decision.

Command 2 (Hermes), kept after its allowlist, 5 lines in 4 files: `ocade_cli/model_switch.py:110,112` (upstream model ids and their examples), `ocade_cli/plugins_cmd_catalog.py:150` (see below), `ocade_cli/source_releases.py:16` (`hermes-assets.carcc.com`), `tui_gateway/methods_display.py:201` (`carcc/hermes-sandbox:desktop`). The one line left after the allowlist is `ocade_cli/auth_constants.py:60` (`DEFAULT_CARCC_CLIENT_ID = "hermes-cli"`, H3, decision 2).

Other in-scope substrings: `PYTHONNOUSERSITE` (`ocade_cli/config.py:114`, `ocade_cli/env_loader.py:666`) and `synchronous` / `asynchronous` (138 lines, mostly `ui-tui`). Both are kept.

### Owner decisions raised by this pass

1. `ocade_cli/plugins_cmd_catalog.py:150`: `_HANDOFF_REPOS` maps `github.com/carcc/hermes-plugin-holographic` to `holographic`. The key must match the URL users installed from. `website/docs/user-guide/features/memory-providers.md:602` documents the archived interim copy under this name. Rename only after the repository is moved.
2. `tui_gateway/methods_display.py:201`: `carcc/hermes-sandbox:desktop` is a published image (audit 2a). Needs registry work.
3. `ocade_cli/source_releases.py:16`: `hermes-assets.carcc.com` needs an infrastructure rename (decision 2).
4. `ocade_cli/web_routers/status.py:547`: `_NOUS_CLOUD_HOSTING` is a constant whose value `"nous_cloud"` is on the shared-metrics wire. It was not renamed, because `_CARCC_CLOUD_HOSTING = "nous_cloud"` would mislead. Rename it together with the value (decision 9).
5. M1 (above): the model-family display name, decision 8.
6. The command 1 gap (above): add `Nous Portal` to the audit's grep.
