# Rebrand audit map: `hermes` / `nous` to OCADE

Audit only. No source files were edited. This document is the map for a later rename-and-delete PR.
Generated 2026-12-09.

## 0. Scope and method

- Tree: tracked files at `f6e6bd97` (branch `claude/cool-carson-2yhcaz`). The audit ran in worktree
  `worktree-agent-af55829ef89f615e2`, fast-forwarded to `f6e6bd97`. The named branch is checked out in the
  main checkout, which was not touched, so this commit sits on the worktree branch.
- `git grep -I` (binaries skipped). Pathspec excludes `*.lock`, `*lock.yaml`, `*lock.json` (uv.lock,
  pnpm-lock.yaml, every package-lock.json). Lockfiles are handled in section 6.
- "files" = `git grep -l`. "occ" = `git grep -o` match count. Word means `-w`: hyphen and dot are
  boundaries, underscore is not.
- The bucket totals in section 2 come from reading context and from path lists. Where a figure is an
  estimate it says so.

## 1. Identifier-aware counts

| Pattern | Mode | Files | Occurrences | Note |
|---|---|---:|---:|---|
| `\bnous\b` | `-wi` | 1,396 | 7,830 | Includes French pronoun, brand, and identifiers split by `-`/`.` |
| `nous` (substring) | `-i` | 2,267 | 15,690 | Includes ~1,200 synchronous/asynchronous hits, see below |
| `nous_` | `-i` | 568 | 4,634 | Snake-case identifiers (`_nous_*`, `nous_route`, `nous_auth.json`) |
| `NOUS_` | case-sensitive | 202 | 740 | Env names and constants, section 4 |
| `nousresearch` | `-i` | 278 | 710 | Hosts, GitHub org, URLs |
| `nous-research` | `-i` | 67 | 306 | npm scope `@nous-research/*` |
| `Nous Research` | `-i` | 32 | 34 | Brand phrase |
| camelCase `\bnous[A-Z]`, `[a-z0-9]Nous`, `Nous[A-Z]` | case-sensitive | 201 | 812 | `nousTheme`, `NousPortalAccountInfo`, `isNous`, `makeNousCloud...` |
| `nous\|hermes` (substring, union) | `-i` | 4,221 | n/a | Union of the two rows above |
| `\bhermes\b` | `-wi` | 2,098 | 5,959 | Includes `hermes-*` matches (hyphen is a boundary) |
| `hermes` (substring) | `-i` | 2,134 | 6,094 | |
| `hermes-` | `-i` | 1,804 | 5,315 | Plugin-catalog holds most of these (1,690 files have a hermes repo URL, section 2c) |
| `hermes_` | `-i` | 23 | 42 | Snake-case identifiers, e.g. `hermes_home` |
| `Hermes` | case-sensitive | 94 | 255 | Brand and class names |
| `HERMES` | case-sensitive | n/a | 9 | All 9 in plugin-catalog doc URLs and one ASCII-art example. Not env names |
| `HERMES_` | case-sensitive | 0 | 0 | No `HERMES_*` env names exist |
| union `nous\|hermes` (word) | `-wi` | 3,373 | n/a | |

Union of the two word patterns: 3,373 files. Union of the two substring patterns: 4,221 files.

### Substring correction

The premise that the substring `nous` matches anonymous and autonomous is wrong. Neither word contains the
letters n-o-u-s ("anonymous" ends in -nymous, "autonomous" in -nomous). The real substring false positives are:

- `synchronous`, `synchronously`, `asynchronous`, `asynchronously`: about 1,190 hits, case-insensitive.
  Uppercase forms add about 26 more (`SYNCHRONOUSLY`, `_SYNCHRONOUS_*`, `SQLITE_DEFAULT_WAL_SYNCHRONOUS`).
  `sqlite_support.py` has 34 substring lines and all of them are `synchronous`, with zero word-level `nous`.
- `luminous` (8), `ominous` (2), `monouso` (3). Not identifiers.
- `PYTHONNOUSERSITE` (5): a CPython environment variable. Keep.
- `annguyenNous` (7): a GitHub handle in `scripts/releases/authors_legacy.py` attribution maps. Keep (f).
- `nNOUS_API_KEY`, `nNOUS_INFERENCE_BASE_URL` (1 each): a literal `\n` escape before `NOUS_` in
  `tests/ocade_cli/test_import_keep_host.py:54` and `tests/tools/test_stage2_hook_nous_routing_env.py:100`.
  Test env-file fixtures. Not identifiers.

Rule for every later edit: never substring-replace. Match with `\b` in perl, or with explicit lookarounds,
and exclude the section 2d/2e/2f items with an allowlist.

## 2. Categories

### (a) Our code and identifiers to rename

Target: `hermes` becomes `ocade`, `Hermes` becomes `OCADE` (brand), `hermes_` becomes `ocade_`, `HERMES_` becomes
`OCADE_`. The `nous` identifiers in this bucket are mostly deleted with (b); the remainder are listed below.

Area breakdown (word-level `-w`, lines (files)). Figures from the same pathspec family as section 1. A blank cell
means the area was not in the top list for that term, not zero:

| Area | `nous` | `hermes` |
|---|---:|---:|
| apps/desktop | 1,329 (255) | 95 (26) |
| tests/ocade_cli | 972 (171) | 87 (38) |
| ocade_cli | 956 (126) | 10 (5) |
| tests/agent | 761 (117) | 24 (13) |
| website/docs | 465 (85) | 59 (35) |
| agent | 445 (73) | |
| web/src | 334 (69) | |
| locales | 318 (33) | 17 (17) |
| website/i18n | 221 (38) | 10 (4) |
| tests/gateway | 192 (58) | 30 (13) |
| tests/tools | 144 (31) | |
| tests/tui_gateway | 125 (18) | 12 (4) |
| evals | 110 (35) | |
| tools | 83 (25) | |
| scripts | 62 (10) | 23 (11) |
| gateway | 48 (19) | |
| ui-tui/src | 40 (17) | |
| plugins/config_backends | | 26 (8) |
| optional-skills | | 15 (8) |
| plugin-catalog | | ~1,700 files, 1 to 9 lines each (see 2c) |

Named identifiers in this bucket that need a new name (not a deletion):

- `docker/sandbox-desktop.Dockerfile:8,10`: image `carcc/hermes-sandbox:desktop`, published by
  `.github/workflows/sandbox-image.yml`. Renaming it changes a published image. Needs registry work.
- `optional-skills/creative/pretext/templates/donut-orbit.html`: `<title>NOUS · pretext</title>`,
  `nousStartTime`, `rasterizeNOUS`, `AUTO_CUBE_AFTER_NOUS_RESOLVE` (36 lines). Bundled template, rename freely.
- Desktop theme accent `apps/desktop/src/themes/accents.ts:24` (id `nous`, label "Nous blue"). Renaming the id
  touches saved user settings, so it needs a migration.
- `ocade_cli/debug.py` (42 lines): `ocade debug share --nous` flag (~93 `--nous` tokens across code and
  docs) and `diagnostics.share_nous`. Part of the Portal upload path (b). Delete the flag with the feature.
- Desktop i18n keys: `apps/desktop/src/i18n/*.ts` (`nousLine`, `reviewedByNous`, `nousBalanceTitle`,
  `makeNousCloudBackendDownError`). Mostly (b). Any survivor needs a key rename across all locale files.

### (b) Nous Portal integration to delete

The Portal is coupled far beyond its own files. Deleting the files alone will not compile or pass tests.

Files named `*nous*` (67 tracked paths, full list in section 3):

- Provider and auth: `plugins/model-providers/nous/` (2 files), `plugins/dashboard_auth/nous/` (2 files),
  `ocade_cli/auth_nous.py` (432 matching lines, the largest), `ocade_cli/nous_auth_keepalive.py`,
  `ocade_cli/proxy/adapters/nous_portal.py`, `scripts/docker_rebootstrap_nous_session.py`.
- Billing and rate guard: `ocade_cli/nous_billing.py`, `agent/nous_rate_guard.py`,
  `ocade_cli/nous_subscription.py`, `ocade_cli/nous_account.py`, `agent/account_usage_nous.py`,
  `agent/nous_wire.py` (`nous.anthropic_wire`), `gateway/nous_grant_notice.py`.
- Catalog and docs: `plugin-catalog/ocade-nous-prices.yaml`, `website/docs/guides/run-ocade-with-nous-portal.md`,
  `website/docs/integrations/nous-portal.md`, and their two zh-Hans mirrors.

Not named `*nous*` but Portal-coupled (need a decision per file, not a blind delete):

- Routing and provider selection: `agent/auxiliary_client.py` (185 matching lines, `_try_nous`,
  `_VISION_AUTO_PROVIDER_ORDER`, `_NOUS_PROVIDER_NAMES`), `agent/agent_init.py` (`provider == "nous"`
  branches), `agent/turn_recovery.py` (64), `agent/credential_pool.py` (56), `agent/error_classifier.py` (25,
  `_NOUS_USAGE_WINDOW_402_CODE`), `agent/turn_api_call.py` (25), `agent/auxiliary_unavailable.py` (36),
  `agent/credits_tracker.py` (57), `agent/subagents/config.py`, `agent/usage_pricing.py`.
- Config and model catalogue: `ocade_cli/models.py` (80, `NOUS_RECOMMENDED_MODELS_MIRROR`), `ocade_cli/models_pricing.py`
  (52), `ocade_cli/model_switch_providers.py` (51), `ocade_cli/tools_config_providers.py` (80),
  `ocade_cli/config_defaults.py` (22, `"NOUS_BASE_URL": _base_url("Nous Portal")`), `ocade_cli/model_setup_flows.py` (53).
- Auth and status: `ocade_cli/auth.py` (94, `_NOUS_PORTAL_ALLOWED_HOSTS`, `DEFAULT_NOUS_PORTAL_URL`),
  `ocade_cli/status_auth.py` (43), `ocade_cli/auth_commands.py` (27), `ocade_cli/portal_cli.py` (28, the
  `ocade portal` command, a Portal name without `nous`), `ocade_cli/web_routers/oauth.py`,
  `ocade_cli/web_routers/status.py` (`_NOUS_CLOUD_HOSTING = "nous_cloud"`).
- Free tier, which is the `nous/welcome` default: `ocade_cli/anon_auth.py` (136 lines, `GUEST_MODEL = "nous/welcome"` at
  line 49), `ocade_cli/guest_handoff.py` (22), `ocade_cli/setup_quick.py` (24). The literal `nous/welcome` occurs
  105 times in 47 files (tests included). `DEFAULT_NOUS_WELCOME_URL` is defined in `ocade_cli/auth_constants.py:59`.
- Other Portal-coupled, not free-tier: `ocade_cli/webapp_access.py` (23), `ocade_cli/backup_keep_host.py` (20).
- Tool gateway: `tools/managed_tool_gateway.py` (37), `tools/tool_backend_helpers.py` (20,
  `NOUS_MANAGED_PROVIDER = "nous"` at line 204, used 71 times). `plugins/web/*` (34).
- Shared constants: `ocade_cli/auth_constants.py` lines 54 to 70 (`DEFAULT_NOUS_PORTAL_URL`, `DEFAULT_NOUS_INFERENCE_URL`,
  `DEFAULT_NOUS_CLIENT_ID = "hermes-cli"` at line 60, the scope constants).
- Desktop: `apps/desktop/electron/portal-session.ts`, `apps/desktop/src/store/free-tier*.ts`,
  `apps/desktop/src/components/free-tier/*`, `apps/desktop/src/components/onboarding/index.tsx`,
  `apps/desktop/src/app/settings/billing/*`. `apps/shared/src/theme-presets.ts` (Nous palette) is theme (a), not (b).
- Generic-looking files that are NOT Portal-coupled: `sqlite_support.py` (all 34 hits are `synchronous`).

Note for the Portal deletion decision: `"nous"` is a persisted provider ID in user `config.yaml` and `auth.json`.
Removing or renaming it needs a config migration (AGENTS.md: bump `_config_version` only for real migrations).

### (c) Third-party `hermes-*` plugin-catalog entries to remove

Classified by the `repo:` URL, not by filename. Totals below are file counts under `plugin-catalog/`
(2,847 yaml entries plus README.md).

| Bucket | Files | Action |
|---|---:|---|
| `repo:` URL contains `hermes` or `nous` | 1,690 | Delete. Third-party plugins, and every such repo is a `hermes-*` project |
| of which: repo owner `NousResearch` (`hermes-official-plugins`, `hermes-labs-plugins`, `hermes-nvidia`) | 38 | Delete. Upstream Nous hub |
| of which: filename starts with `ocade-` but repo is `hermes-*` | 359 | Delete. Name does not make them ours. Do not rename the files |
| `hermes` mentioned in the file but no hermes/nous repo URL (descriptions, install text) | 220 | Review one by one. Likely third-party. `hermagotchi.yaml` and `hermetic.yaml` are text-only |
| `plugin-catalog/README.md` | 1 | Keep identical to its developer-guide mirror (AGENTS.md routing table). Edit both |

Other catalog noise: `plugin-catalog/ocade-entity54.yaml` and `deepinfra-sandbox.yaml` also carry `hermes` in repo
names. `ocade-nous-prices.yaml` is the only nous-named file (section 3).

### (d) External hosts and model IDs that must stay

The tables give the exact host and its count. "Verify" means the rename audit cannot confirm the host exists.
Several `carcc.com` hosts look like one-for-one substitutions of `nousresearch.com` hosts, so they may come from
an earlier substring rewrite. Do not call them valid or broken without checking DNS or the provider catalogue.

Hosts owned by OCADE (`carcc.com`). Keep, verify each:

| Host | Count | Note |
|---|---:|---|
| `ocade.carcc.com` | 299 | OCADE-named. Keep |
| `ocade-agent.carcc.com` | 99 | OCADE-named. Keep |
| `ocade-assets.carcc.com` | 17 | OCADE-named. Keep |
| `setup.ocade.carcc.com`, `setup.ocade-agent.carcc.com` | 1, 1 | Keep |
| `hermes-assets.carcc.com` | 25 | Keep until the asset host is migrated. Hostname contains `hermes`, so it needs an infrastructure rename |
| `inference-api.carcc.com` | 21 | Verify. Mirror of `inference-api.nousresearch.com` |
| `config-config.carcc.com` | 2 | Verify. Mirror of `config-config.nousresearch.com` (4) |
| `inference.carcc.com` | 2 | Verify. Mirror of `inference.nousresearch.com` |
| `WELCOME-API.CARCC.COM` | 1 | Verify. Uppercase mirror of `welcome-api` |
| `hermes.carcc.com` | 1 | Verify |
| `telemetry.carcc.com` | 1 | Verify. Outbound telemetry needs an opt-in gate (AGENTS.md) |
| `connector-gateway.carcc.com` | 1 | Verify |
| `agents.carcc.com` (+ `ares-3009.agents` 10, `lab.agents` 5, `lab--app.agents` 4, `agent-1.agents` 2, `native.agents` 2, `test.agents` 1, `test-agent.agents` 1, `otter--app.agents` 1) | 4 + 26 | Verify |
| `evil-connector-gateway.carcc.com` | 2 | Test fixture (adversarial host). Keep |

Hosts owned by Nous. Delete with the Portal (b), unless a reference survives:

| Host | Count |
|---|---:|
| `portal.nousresearch.com` | 247 |
| `inference-api.nousresearch.com` | 170 |
| `welcome-api.nousresearch.com` | 25 |
| `inference.nousresearch.com` | 11 |
| `hermes-assets.nousresearch.com` | 11 (also `origin` in `pm/artifact-mirror.json:2`, decision) |
| `stg-inference-api.nousresearch.com` | 10 |
| `agent.nousresearch.com` | 5 |
| `openai-audio-gateway.nousresearch.com` | 4 |
| `config-config.nousresearch.com` | 4 |
| `tool-gateway.nousresearch.com`, `staging.nousresearch.com`, `firecrawl-gateway.nousresearch.com`, `connector-gateway.nousresearch.com` | 3 each |
| `tools.nousresearch.com`, `telemetry.nousresearch.com`, `gateway.nousresearch.com`, `api.nousresearch.com` | 2 each |
| `web-assets.nousresearch.com` (`NOUS_RECOMMENDED_MODELS_MIRROR`) | 1 |
| `agents.nousresearch.com`, `agent-1.agents.nousresearch.com` (2), `ares-3009.agents.nousresearch.com` (2), `otter--app.agents.nousresearch.com` | 1, 2, 2, 1 |
| `nousresearch.com` (bare apex, all uses) | 29 |
| `profile.example.nousresearch.com`, `launch.example.nousresearch.com` | 2 each. Test fixture |
| `portal.example-env.nousresearch.com`, `inference.example-env.nousresearch.com` | 1 each. Test fixture |

Third-party and GitHub references:

| Reference | Count | Action |
|---|---:|---|
| `github.com/NousResearch/hermes-official-plugins` (+ `raw.githubusercontent.com` 26) | 52 + 26 | (c) delete |
| `github.com/NousResearch/hermes-labs-plugins` (+ raw 6) | 20 + 6 | (c) delete |
| `github.com/NousResearch/hermes-nvidia` | 4 | (c) delete |
| `github.com/NousResearch/misaki.git` | 3 | Keep pinned, or replace. `pyproject.toml:531`, `uv.lock:2942,3957` (same commit `f03fd2be...`) |
| `@nous-research/ui` 0.19.1 | 3 lock entries | Replace. `web/package.json:22`, `pnpm-lock.yaml:721,1660,7483` |
| `@nous-research/image-size` 2.0.3 | 2 | Replace with upstream `image-size`. `website/package.json:48`, `website/package-lock.json:3614,3616` |
| `hermes-parser`, `hermes-estree` (Meta's JS parser, npm) | 6 in pnpm-lock.yaml | Keep. Unrelated third-party packages |
| Third-party plugin repos (`rndaom/Hermes3DS`, `Qhantom-Labs/hermes64-media`, `dragon888code/hermes-0g-provider`, ...) | 1 to 7 each | (c) delete |
| `hermes.fly.dev` (13 https + 1 http), `hermes.tail.ts.net` 2, `team.hermes.cloud` 3, `agent.example.hermes.cloud` 2, `hermesmade.lol` 2, `hermes-temp-hello.serene-temple.workers.dev` 2 | 25 | Verify each. Probably third-party or docs examples |
| Test and example hosts: `hermes.lan` 8, `hermes-file.invalid` 7, `hermes.test` 4, `hermes-home.invalid` 3, `nous.example` 11, `nous.test` / `portal.nous.test` / `old-portal.nous.test` / `api.nous.test` 2 each, `nous.mine.example` 2, `hermes.localhost` 1, `hermes-webapp.test` 1, `hermes-callback.example` 1, `hermes-assets.example.invalid` 1, `inference.nous.example` 1, `this-agent.agents.nous.test` 1 | ~50 | Fixtures. Keep (rename optional, as (a)) |

Model IDs. These are upstream model identifiers and must not change. The rename must exclude them:

| Model ID | Count |
|---|---:|
| `hermes-4` | 74 |
| `hermes-4-405b` | 33 |
| `Hermes-4-405B` | 14 |
| `Hermes-4-70B` | 13 |
| `Hermes-4` | 13 |
| `hermes-4-70b` | 12 |
| `Hermes-4.5` | 7 |
| `carcc/hermes-4-405b` | 6 |
| `nous/hermes-4` | 5 |
| `hermes-3` | 4 |
| `Hermes-4.3-36B-Q5_K_M` | 4 |
| `nous-hermes-3` | 3 |
| `hermes-4-mini` | 3 |
| `hermes-4-8b` | 3 |
| `Carcc/Hermes-3-Llama-3.1-70B` | 3 |
| `openrouter/hermes3` | 2 |
| `hermes-4.5-405b`, `hermes-3-llama-3.1-8b`, `hermes-3-llama-3.1-70b`, `hermes-3-405b`, `carcc/hermes-3-`, `Hermes-4.3-36B`, `Hermes-4-Llama-3.1-405B`, `Carcc/Hermes-4-70B` | 2 each |
| `openrouter/carcc/hermes-4-405b`, `carcc/hermes-4-70b`, `hermes-3-llama-3.1-405b`, `hermes-3-70b`, `carcc/hermes-3-llama-3.1-70b`, `hermes_4_70b` | 1 each |

Verify before keeping: the `carcc/` and `Carcc/` variants (16 occurrences). The `carcc/hermes-4-405b` ID
appears in `tests/fixtures/prompt_surface/prompts/cli.ocade.txt:87`. Changing it would change a snapshot.

Also (d), not a model: `DEFAULT_NOUS_CLIENT_ID = "hermes-cli"` (`ocade_cli/auth_constants.py:60`) is an OAuth client
registered on the Nous server. Do not rename it without the server side. Delete it with (b).

### (e) French "nous" in locale files: leave alone

Rule: the pronoun ("we") stays. The brand ("Nous", the company or Portal) is handled with (b).
Most French "Nous" hits are the brand, with a singular verb ("Nous ne peut pas" is the company). Only lowercase
first-person-plural pronouns are kept.

Lowercase pronoun lines (keep):

- `apps/desktop/src/i18n/fr_first_run.ts:64`: "nous ferons quelque chose de génial"
- `apps/desktop/src/i18n/intro-fr.ts:91`: "nous en examinerons la forme"
- `locales/fr.yaml:2085`: "où nous en étions"

Lowercase non-pronoun lines (identifiers or brand, not pronoun; act with (b) or (a)):

- `apps/desktop/src/i18n/fr.ts:1957`: "avec nous/welcome" (model ID, (b))
- `locales/fr.yaml:8161`: "ocade auth add nous" (provider ID, (b))
- `locales/fr.yaml:5577`: `billing_cta_nous` (key, (a)/(b))
- `locales/fr.yaml:385`, `:397`: `ocade debug share --nous`, key `nous_refused` (b)

Brand lines, capital N, in fr files (the bulk, roughly 85 lines across `locales/fr.yaml`, `locales/fr.tui.yaml`,
`apps/desktop/src/i18n/fr*.ts`, `redesign/fr.ts`, `intro-fr.ts`): handled with (b). Remove or rewrite per line when
the Portal is deleted. Examples: `locales/fr.yaml:2123` ("La connexion Nous Portal de cette passerelle"),
`locales/fr.tui.yaml:588` ("Plus de crédits Nous"), `apps/desktop/src/i18n/fr.ts:1954` ("Vous utilisez l'offre gratuite Nous").

Per-locale counts (word `nous`): `locales/fr.yaml` 14, `locales/fr.tui.yaml` 6, `apps/desktop/src/i18n/fr.ts` 52, the
other fr*.ts files 1 to 4 each. In `locales/*.yaml` every other locale (af, ar, de, en, es, ga, hu, it, ja, ko, pt, ru, tr, uk, zh-hant, ...)
carries the brand only, 6 to 14 lines per file (the `*.tui.yaml` files have 6 each).

### (f) Legal, upstream, and attribution: keep

- `legal/upstream/LICENSE.MIT:3`: "Copyright (c) 2025 Nous Research". Keep.
- Root `LICENSE`: 0 hits. `plugins/security-guidance/NOTICE`: 0 hits.
- `scripts/releases/authors.py` and `authors_legacy.py`: attribution maps with GitHub handles such as
  `annguyenNous`. Keep. Do not rename handles.
- `plugins/ocade-achievements/LICENSE`, `plugins/security-guidance/LICENSE`: contain no hits.

## 3. Path renames

Every tracked path with `nous` or `hermes` in its name. 67 paths (`git ls-files | grep -iE '(^|[_./-])(nous|hermes)([_./-]|$)'`
excluding one false positive). 0 paths contain `hermes`.

Excluded false positive: `tests/persistence_sqlite/core/test_state_synchronous_pragma.py` (matches `nous` inside
"synchronous"). Keep.

Action column: "delete" is the default, because all 67 belong to Portal integration (b). "If kept" is the name to use
if the Portal survives in any form. The name uses `portal_` in place of `nous_`.

| Path | Action | If kept |
|---|---|---|
| `agent/account_usage_nous.py` | delete (b) | `agent/account_usage_portal.py` |
| `agent/nous_rate_guard.py` | delete (b) | `agent/portal_rate_guard.py` |
| `agent/nous_wire.py` | delete (b) | `agent/portal_wire.py` |
| `gateway/nous_grant_notice.py` | delete (b) | `gateway/portal_grant_notice.py` |
| `ocade_cli/auth_nous.py` | delete (b) | `ocade_cli/auth_portal.py` |
| `ocade_cli/nous_account.py` | delete (b) | `ocade_cli/portal_account.py` |
| `ocade_cli/nous_auth_keepalive.py` | delete (b) | `ocade_cli/portal_auth_keepalive.py` |
| `ocade_cli/nous_billing.py` | delete (b) | `ocade_cli/portal_billing.py` |
| `ocade_cli/nous_subscription.py` | delete (b) | `ocade_cli/portal_subscription.py` |
| `ocade_cli/proxy/adapters/nous_portal.py` | delete (b) | `ocade_cli/proxy/adapters/portal.py` |
| `plugin-catalog/ocade-nous-prices.yaml` | delete (c) | (none) |
| `plugins/dashboard_auth/nous/__init__.py` | delete (b) | `plugins/dashboard_auth/portal/__init__.py` |
| `plugins/dashboard_auth/nous/plugin.yaml` | delete (b) | `plugins/dashboard_auth/portal/plugin.yaml` |
| `plugins/model-providers/nous/__init__.py` | delete (b) | `plugins/model-providers/portal/__init__.py` (provider ID migration) |
| `plugins/model-providers/nous/plugin.yaml` | delete (b) | `plugins/model-providers/portal/plugin.yaml` |
| `scripts/docker_rebootstrap_nous_session.py` | delete (b) | `scripts/docker_rebootstrap_portal_session.py` |
| `tests/agent/test_auxiliary_client_nous_401_cache_key.py` | delete with code | `tests/agent/test_auxiliary_client_portal_401_cache_key.py` |
| `tests/agent/test_auxiliary_unavailable_nous_reason.py` | delete with code | `tests/agent/test_auxiliary_unavailable_portal_reason.py` |
| `tests/agent/test_credential_pool_nous_refresh_stampede.py` | delete with code | `tests/agent/test_credential_pool_portal_refresh_stampede.py` |
| `tests/agent/test_credential_pool_nous_transient_401.py` | delete with code | `tests/agent/test_credential_pool_portal_transient_401.py` |
| `tests/agent/test_image_routing_nous_catalog.py` | delete with code | `tests/agent/test_image_routing_portal_catalog.py` |
| `tests/agent/test_nous_credits_gauge.py` | delete with code | `tests/agent/test_portal_credits_gauge.py` |
| `tests/agent/test_nous_credits_snapshot.py` | delete with code | `tests/agent/test_portal_credits_snapshot.py` |
| `tests/agent/test_nous_fallback_unavailable.py` | delete with code | `tests/agent/test_portal_fallback_unavailable.py` |
| `tests/agent/test_nous_key_pre_expiry_adoption.py` | delete with code | `tests/agent/test_portal_key_pre_expiry_adoption.py` |
| `tests/agent/test_nous_portal_anthropic_wire.py` | delete with code | `tests/agent/test_portal_anthropic_wire.py` |
| `tests/agent/test_nous_rate_guard.py` | delete with code | `tests/agent/test_portal_rate_guard.py` |
| `tests/agent/test_nous_transient_401_interrupt.py` | delete with code | `tests/agent/test_portal_transient_401_interrupt.py` |
| `tests/agent/test_nous_usage_profile_context.py` | delete with code | `tests/agent/test_portal_usage_profile_context.py` |
| `tests/agent/test_nous_welcome_client_contract.py` | delete with code | `tests/agent/test_portal_welcome_client_contract.py` |
| `tests/agent/test_nous_wire_auto.py` | delete with code | `tests/agent/test_portal_wire_auto.py` |
| `tests/agent/test_usage_nous_section.py` | delete with code | `tests/agent/test_usage_portal_section.py` |
| `tests/gateway/test_nous_grant_notice.py` | delete with code | `tests/gateway/test_portal_grant_notice.py` |
| `tests/ocade_cli/test_auth_nous_provider.py` | delete with code | `tests/ocade_cli/test_auth_portal_provider.py` |
| `tests/ocade_cli/test_nous_account.py` | delete with code | `tests/ocade_cli/test_portal_account.py` |
| `tests/ocade_cli/test_nous_anthropic_wire_default.py` | delete with code | `tests/ocade_cli/test_portal_anthropic_wire_default.py` |
| `tests/ocade_cli/test_nous_auth_keepalive.py` | delete with code | `tests/ocade_cli/test_portal_auth_keepalive.py` |
| `tests/ocade_cli/test_nous_auth_status_cache.py` | delete with code | `tests/ocade_cli/test_portal_auth_status_cache.py` |
| `tests/ocade_cli/test_nous_billing_request.py` | delete with code | `tests/ocade_cli/test_portal_billing_request.py` |
| `tests/ocade_cli/test_nous_inference_url_validation.py` | delete with code | `tests/ocade_cli/test_portal_inference_url_validation.py` |
| `tests/ocade_cli/test_nous_nonproduction_inference_host.py` | delete with code | `tests/ocade_cli/test_portal_nonproduction_inference_host.py` |
| `tests/ocade_cli/test_nous_ocade_non_agentic.py` | delete with code | `tests/ocade_cli/test_portal_ocade_non_agentic.py` |
| `tests/ocade_cli/test_nous_picker_cached_only_key.py` | delete with code | `tests/ocade_cli/test_portal_picker_cached_only_key.py` |
| `tests/ocade_cli/test_nous_picker_on_sale.py` | delete with code | `tests/ocade_cli/test_portal_picker_on_sale.py` |
| `tests/ocade_cli/test_nous_picker_pricing_cached_only.py` | delete with code | `tests/ocade_cli/test_portal_picker_pricing_cached_only.py` |
| `tests/ocade_cli/test_nous_policy_filter.py` | delete with code | `tests/ocade_cli/test_portal_policy_filter.py` |
| `tests/ocade_cli/test_nous_policy_surfaces.py` | delete with code | `tests/ocade_cli/test_portal_policy_surfaces.py` |
| `tests/ocade_cli/test_nous_portal_staging_allowlist.py` | delete with code | `tests/ocade_cli/test_portal_staging_allowlist.py` |
| `tests/ocade_cli/test_nous_proxy_auth.py` | delete with code | `tests/ocade_cli/test_portal_proxy_auth.py` |
| `tests/ocade_cli/test_nous_reasoning_metadata.py` | delete with code | `tests/ocade_cli/test_portal_reasoning_metadata.py` |
| `tests/ocade_cli/test_nous_recommendation_disk_cache.py` | delete with code | `tests/ocade_cli/test_portal_recommendation_disk_cache.py` |
| `tests/ocade_cli/test_nous_recommendation_mirror.py` | delete with code | `tests/ocade_cli/test_portal_recommendation_mirror.py` |
| `tests/ocade_cli/test_nous_session_validity.py` | delete with code | `tests/ocade_cli/test_portal_session_validity.py` |
| `tests/ocade_cli/test_nous_shared_store_freshness.py` | delete with code | `tests/ocade_cli/test_portal_shared_store_freshness.py` |
| `tests/ocade_cli/test_nous_subscription.py` | delete with code | `tests/ocade_cli/test_portal_subscription.py` |
| `tests/ocade_cli/test_web_server_nous_recommended_default.py` | delete with code | `tests/ocade_cli/test_web_server_portal_recommended_default.py` |
| `tests/plugins/config_backends/test_remote_nous_cold_boot.py` | delete with code | `tests/plugins/config_backends/test_remote_portal_cold_boot.py` |
| `tests/plugins/dashboard_auth/test_nous_peer_pass.py` | delete with code | `tests/plugins/dashboard_auth/test_portal_peer_pass.py` |
| `tests/plugins/dashboard_auth/test_nous_provider.py` | delete with code | `tests/plugins/dashboard_auth/test_portal_provider.py` |
| `tests/plugins/model_providers/test_nous_profile.py` | delete with code | `tests/plugins/model_providers/test_portal_profile.py` |
| `tests/tools/test_docker_rebootstrap_nous_session.py` | delete with code | `tests/tools/test_docker_rebootstrap_portal_session.py` |
| `tests/tools/test_stage2_hook_nous_routing_env.py` | delete with code | `tests/tools/test_stage2_hook_portal_routing_env.py` |
| `tests/tui_gateway/test_diagnostics_share_nous.py` | delete with code | `tests/tui_gateway/test_diagnostics_share_portal.py` |
| `website/docs/guides/run-ocade-with-nous-portal.md` | delete (b) | `website/docs/guides/run-ocade-with-portal.md` |
| `website/docs/integrations/nous-portal.md` | delete (b) | `website/docs/integrations/portal.md` |
| `website/i18n/zh-Hans/.../guides/run-ocade-with-nous-portal.md` | delete (b) | mirror of the English rename |
| `website/i18n/zh-Hans/.../integrations/nous-portal.md` | delete (b) | mirror of the English rename |

Hermes paths: none. The one `hermes` file named after a product (`carcc/hermes-sandbox`) is an image name, not a path.

## 4. Env names

Full distinct list, every uppercase token containing `NOUS` or `HERMES`. Count is total occurrences across tracked
files, excluding lockfiles. Class: E = env-read (verified from code), T = theme color, W = wire enum,
C = constant, identifier, or test-only. Test-only names are marked (test).

Env-read names (E):

| Name | Count | Where it is read |
|---|---:|---|
| `NOUS_INFERENCE_BASE_URL` | 98 | `agent/auxiliary_client.py:2327` via `_scoped_key_env`; `docker/stage2-hook.sh:554` loop; `ocade_cli/anon_auth.py` |
| `NOUS_API_KEY` | 71 | `apps/desktop/e2e/cross-gateway-group.spec.ts:37` (`process.env`); `evals/browser_use/single_run.py:67`; `agent/proxy_sources/iron_proxy.py:58`; `key_env:` config; 16 workflow `env:` blocks |
| `NOUS_PORTAL_BASE_URL` | 23 | `apps/desktop/electron/portal-session.ts:32` (`process.env`); `docker/stage2-hook.sh:554`; `ocade_cli/anon_auth.py` override |
| `NOUS_BASE_URL` | 7 | `ocade_cli/config_defaults.py:2675`; documented env override in `website/docs/reference/environment-variables.md:20` |
| `NOUS_IMAGE_MODEL` | 1 | `plugins/image_gen/openrouter/__init__.py:827` (`model_env_var`) |
| `OCADE_NOUS_TIMEOUT_SECONDS` | 9 | `agent/auxiliary_client.py:1987,3602`, `agent/client_lifecycle.py:693`; allowlist `agent/secret_scope.py:244` |
| `OCADE_NOUS_MIN_KEY_TTL_SECONDS` | 4 | `agent/auxiliary_client.py:1049` (`os.getenv`) |
| `BUBENCH_NOUS_TOKEN` | 1 | `evals/browser_use/single_run.py:108` |
| `BUBENCH_NOUS_BASE_URL` | 1 | `evals/browser_use/single_run.py:112` |

Theme colors (T):

| Name | Count | Where |
|---|---:|---|
| `NOUS_ACCENT` | 6 | `apps/desktop/src/themes/accents.ts:9` (`#0053fd`) |
| `NOUS_BLUE` | 7 | `apps/desktop/src/app/settings/billing/tier-art.tsx:10` (`#0000f2`); `apps/desktop/src/themes/retint.test.ts:14` (`#0053FD`) |
| `NOUS_ALT_BLUE` | 8 | `apps/shared/src/theme-presets.ts:59` (`#0053FD`) |
| `NOUS_ALT_NAVY` | 2 | `apps/shared/src/theme-presets.ts:60` (`#1540B1`) |
| `NOUS_ALT_CREAM` | 7 | `apps/shared/src/theme-presets.ts:61` (`#FFE6CB`) |

Wire enum (W):

| Name | Count | Where |
|---|---:|---|
| `NEEDS_NOUS_AUTH` | 8 (7 non-test, 1 test) | `apps/shared/src/gateway-contract.openrpc.json:51486`, `apps/desktop/src/app/capabilities/connectors/*`. Crosses the gateway contract. Rename only with a contract regen |

Constants, identifiers and test-only names (C):

| Name | Count | Note |
|---|---:|---|
| `NOUS_MANAGED_PROVIDER` | 71 | `tools/tool_backend_helpers.py:204` = `"nous"`. Value is a persisted provider ID |
| `DEFAULT_NOUS_PORTAL_URL` | 47 | `ocade_cli/auth_constants.py:54` |
| `DEFAULT_NOUS_SCOPE` | 25 | `ocade_cli/auth_constants.py:66` |
| `DEFAULT_NOUS_INFERENCE_URL` | 22 | `ocade_cli/auth_constants.py:55` |
| `DEFAULT_NOUS_WELCOME_URL` | 7 | `ocade_cli/auth_constants.py:59` |
| `DEFAULT_NOUS_CLIENT_ID` | 8 | `ocade_cli/auth_constants.py:60` = `"hermes-cli"` |
| `NOUS_TOKEN` | 11 | test-only, `tests/plugins/config_backends/stub_plane.py:30` |
| `NOUS_URL` | 8 | test-only, `tests/agent/test_credits_notice_route_switch.py:12` |
| `NOUS_HOST` | 8 | test-only, `tests/agent/test_auxiliary_auth_rung_fallthrough.py:45` |
| `NOUS_HEADERS` | 2 | test-only |
| `NOUS_PORTAL` | 3 | test-only |
| `NOUS_ROUTE` | 4 | test-only |
| `NOUS_KEY`, `NOUS_CLOUD` | 1 each | test-only |
| `NOUS_DEVICE_CODE_SOURCE` | 11 | `ocade_cli/auth_constants.py:67` |
| `NOUS_INVOKE_JWT_MIN_TTL_SECONDS` | 9 | `ocade_cli/auth_constants.py:70` |
| `NOUS_BILLING_MANAGE_SCOPE` | 8 | `ocade_cli/auth_constants.py:65` |
| `NOUS_INFERENCE_INVOKE_SCOPE` | 7 | `ocade_cli/auth_constants.py:64` |
| `NOUS_INVOKE_SCOPE` | 5 | test-only |
| `NOUS_AUTH_PATH_INVOKE_JWT` | 8 | `ocade_cli/auth_constants.py:68` |
| `NOUS_AUTH_KEEPALIVE_INTERVAL_SECONDS` | 8 | `ocade_cli/nous_auth_keepalive.py:29` |
| `NOUS_AUTH_KEEPALIVE_INTERVAL_CONFIG_KEY` | 6 | config key name `keepalive_interval_seconds` |
| `NOUS_AUTH_KEEPALIVE_MIN_INTERVAL_SECONDS`, `NOUS_AUTH_KEEPALIVE_TICKS_PER_LIFETIME`, `NOUS_AUTH_KEEPALIVE_INITIAL_DELAY_SECONDS` | 2 each | `ocade_cli/nous_auth_keepalive.py` |
| `NOUS_DEVICE_CODE_GRANT_LIFETIME_DAYS` | 2 | `ocade_cli/auth_nous.py:88` |
| `NOUS_SESSION_VALID` / `_TERMINAL` / `_UNKNOWN` | 3 / 3 / 4 | `ocade_cli/auth_nous.py:1529-1531` |
| `NOUS_SHARED_STORE_FILENAME` | 3 | `ocade_cli/auth_nous.py:436` = `"nous_auth.json"` (a file on disk) |
| `NOUS_RECOMMENDED_MODELS_MIRROR` | 4 | `ocade_cli/models.py:351` |
| `NOUS_OTHER_ROUTE_HEADING` | 7 | `agent/account_usage_nous.py:318` |
| `NOUS_PROVIDER_ID` | 7 | `apps/desktop/src/store/free-tier.ts:13` = `'nous'` |
| `NOUS_FALLBACK` | 2 | `apps/desktop/src/components/onboarding/index.tsx:570` |
| `NOUS_` (bare) | 13 | prefix in string concatenation |
| `_NOUS_*`, `_DEFAULT_NOUS_*`, `_ALLOWED_NOUS_*`, `_SHARED_NOUS_STORE`, `WARM_NOUS_FIELDS`, `OTHER_NOUS_*`, `PROD_NOUS_INFERENCE`, `AUTO_CUBE_AFTER_NOUS_RESOLVE`, `HAS_NOUS`, `LIVE_NOUS_API_KEY`, `rasterizeNOUS`, `BUBENCH_*` | 2 to 47 each | Private module constants and CI names. Rename with their modules |
| `OCADE_*` tunables above | | Env names with `OCADE_` prefix are fine, but AGENTS.md rejects new `OCADE_*` for non-secret config. Move to `config.yaml` or delete with (b) |

HERMES names: none. `HERMES` appears 9 times as text (not env), and `HERMES_*` appears 0 times.

Test-only names (test) are not read by product code. They are set in fixtures. Rename them with their tests.

## 5. Workflow secret names

- `secrets.LIVE_NOUS_API_KEY` (`.github/workflows/live-providers.yml:99`; comment at line 11). The only real secret
  name. Renaming it means creating a new repository secret. Delete with (b), or rename to the provider-neutral name
  if a Nous-key provider stays.
- `HAS_NOUS` (`live-providers.yml:46,56`): a derived flag, rename with the job.
- `NOUS_API_KEY: ""` env entries (not secrets): 16 lines across `tests.yml` (4), `tests-os.yml` (2),
  `windows-desktop-attach-e2e.yml` (2), `windows-install-update-e2e.yml` (1), `remote-backends.yml` (1),
  `docker.yml` (1), `catalog-tests.yml` (1), `e2e-desktop.yml` (1), `e2e-desktop-update.yml` (1),
  `e2e-desktop-core.yml` (1), `live-providers.yml` (1). These set an empty value for an env name the tests read.
  Rename with the env name.
- `.github/workflows/repo-guards.yml:438`: a comment naming `assets/nous-girl-*.svg`. The file is not tracked, so
  the comment is stale. Fix the comment, not the assets.
- `.github/ISSUE_TEMPLATE/bug_report.yml`, `setup_help.yml`: the word "Nous" in text. (b).

## 6. Generated fixtures and lockfiles

| File | Hits | Regenerate? | Note |
|---|---:|---|---|
| `tests/fixtures/prompt_surface/prompts/cli.ocade.txt:87` | 1 | Only if the rendered prompt or `tools[]` changes | Holds the model ID `carcc/hermes-4-405b` (d). Keep the ID. Regenerate with `scripts/ci/prompt_surface.py render`. Changing the snapshot needs ocade-core approval (AGENTS.md). `surfaces.json` and `tools/*.json` have 0 hits, so a brand-only rename should not change the snapshot. Removing any Portal-backed tool from `tools[]` would change it |
| `uv.lock` | 2 | Only if `pyproject.toml` changes. Run `ocade pm lock` | `misaki` git source at `f03fd2be...` (d) |
| `pm/uv.lock` | 0 | No | |
| `pnpm-lock.yaml` | 9 | Yes, after `@nous-research/ui` is replaced | `@nous-research/ui@0.19.1` at lines 721 (web importer), 1660, 7483. `hermes-parser` and `hermes-estree` at 4240, 4243, 9869, 10312, 10314, 10316 are Meta packages, keep |
| `website/package-lock.json` | 2 | Yes, after `@nous-research/image-size` is replaced | lines 3614, 3616 |
| `scripts/whatsapp-bridge/package-lock.json`, `plugins/platforms/photon/sidecar/package-lock.json`, `apps/bootstrap-installer/src-tauri/Cargo.lock` | 0 | No | |
| `apps/shared/src/gateway-contract.generated.ts`, `apps/shared/src/gateway-contract.openrpc.json` | 1 + 1 (`NEEDS_NOUS_AUTH`) | Yes, with `scripts/gen_gateway_contracts.py` | Generator confirmed present |
| `scripts/boundary_lint_baseline.json` | 32 lines | Yes, after the deletions | Baseline of core/plugin crossings. Deleting Portal files shrinks it. Adding a new crossing fails the suite |
| `plugin-catalog/README.md` and its developer-guide mirror | text | Edit both together | AGENTS.md: keep identical |

## 7. Ordered rename plan

Run each step as its own PR or commit. Verify after each step.

1. Decide the Portal scope (section 9). Nothing below is safe until this is decided.
2. Delete Portal-named files (section 3, "delete") with `git rm`. Remove the matching tests and docs (both languages).
   Remove the `plugin-catalog/ocade-nous-prices.yaml` entry.
3. Cut the Portal-coupled code from non-named files (section 2b list). Use AST-aware edits, not sed. Start with
   `agent/auxiliary_client.py` and `agent/agent_init.py`, which carry the `"nous"` routing tables. Then
   `ocade_cli/anon_auth.py` and the `nous/welcome` default. Then `ocade_cli/auth_constants.py`.
   Config migration: `"nous"` as a provider ID persisted in `config.yaml` and `auth.json` needs a migration step.
4. Delete the (c) catalog entries whose `repo:` URL matches the pattern. Edit the README and its developer-guide mirror.
   Run `tests/ci/test_docs_drift.py`.
5. Rename (a) identifiers with a word-boundary perl. Exclude section 2d/2e/2f and model IDs with the allowlist:

   ```
   perl -pi -e 'next if /(?:[Hh]ermes|HERMES)[-_.]?[0-9]|[Cc]arcc\/[Hh]ermes|hermes-assets|hermes\.(?:fly\.dev|tail\.ts\.net|lan|localhost|test|invalid|cloud)|NousResearch\//; s/\bhermes\b/ocade/g; s/\bHermes\b/OCADE/g; s/\bHERMES\b/OCADE/g; s/\bhermes_/ocade_/g; s/\bHERMES_/OCADE_/g' <file list>
   ```

   Build the file list with `git grep -lIwE 'hermes' -- . ':!*.lock' ':!*lock.yaml' ':!*lock.json' ':!legal/upstream'`,
   then drop the (c) paths already deleted.
   Before the rename, check collisions: for every `hermes_<x>` token, confirm `ocade_<x>` does not already exist.
   Do not rename `DEFAULT_NOUS_CLIENT_ID = "hermes-cli"`, the model IDs, `hermes-assets.carcc.com`, or the
   `carcc/hermes-sandbox` image name without the matching server or registry change.
6. Any surviving `nous` identifiers are renamed in the same way (`\bnous_` to `portal_`, or to the new home). Do not
   substring-replace `nous`. Exclude section 2e (French) and 2f (legal and attribution) with pathspecs.
7. Regenerate: `scripts/ci/prompt_surface.py render` (needs ocade-core approval), `scripts/gen_gateway_contracts.py`,
   `ocade pm lock` (only if `pyproject.toml` changed), `pnpm install` for `web/` and `website/`, and update
   `scripts/boundary_lint_baseline.json`.
8. Run `scripts/check` and `scripts/run_tests.sh` (never bare pytest). Run the three verification greps below.

### Verification greps (zero-match for categories a and b)

Run from the worktree root. Expected residue after the plan: only the (d) keeps, (e) pronouns, and (f) items
listed in each comment. Anything else is a miss.

```
# (a)+(b): Nous. Case-sensitive camelCase is included.
git grep -nIE '(^|[^A-Za-z])nous([^A-Za-z]|$)|nous_|NOUS_|nousresearch|nous-research|Nous Research|nous[A-Z]|[a-z0-9]Nous|Nous[A-Z]' -- . ':!legal/upstream' ':!*.lock' ':!*lock.yaml' ':!*lock.json' ':!locales/fr*' ':!apps/desktop/src/i18n/fr*' ':!apps/desktop/src/i18n/intro-fr.ts' ':!apps/desktop/src/i18n/redesign/fr.ts' ':!scripts/releases/authors*.py' ':!docs/rebrand-audit.md'

# (a)+(b): Hermes. Model IDs, carcc mirrors and the hermes-assets host are the allowed residue.
git grep -nIE '(^|[^A-Za-z])[Hh]ermes([^A-Za-z]|$)|hermes_|HERMES' -- . ':!legal/upstream' ':!*.lock' ':!*lock.yaml' ':!*lock.json' ':!docs/rebrand-audit.md' | grep -vE 'hermes-?[0-9]|Hermes-?[0-9]|[Cc]arcc/[Hh]ermes|hermes-assets|hermes\.(fly\.dev|tail\.ts\.net|lan|localhost|test|invalid|cloud)'

# Env names: expect zero outside the (d) allowlist and test fixtures.
git grep -nIE '[A-Za-z0-9_]*(NOUS|HERMES)_[A-Za-z0-9_]*' -- . ':!*.lock' ':!*lock.yaml' ':!*lock.json' ':!docs/rebrand-audit.md'

# Paths: expect no output.
git ls-files | grep -iE '(^|[_./-])(nous|hermes)([_./-]|$)'
```

Current baseline (before any change), same pathspecs, file counts:

- Nous, with the first command as written (French, legal, authors, this doc, and lockfiles excluded): 1,322 files.
- Hermes, with the second command's pattern and excludes but before its `grep -v` allowlist: about 2,046 files.

## 8. Open decisions

1. Portal scope. Deleting the Portal (b) removes the free tier (`nous/welcome`), the `nous` provider, Tool Gateway
   routing, the Nous model catalogue, and the diagnostics `--nous` upload. It touches about 60 core files, not just
   the 67 named paths. Confirm before step 2.
2. Persisted identifiers that users already have: provider ID `nous`, theme ID `nous`, OAuth client `hermes-cli`
   (server-registered), the `nous_auth.json` shared store, and `NOUS_MANAGED_PROVIDER = "nous"`. Renames need migrations
   in `config.yaml`, `auth.json` and the server.
3. `carcc.com` hosts that mirror Nous hosts (`inference-api`, `inference`, `config-config`, `welcome-api`,
   `hermes-assets`). Confirm each exists before keeping it. The `hermes-assets.carcc.com` name needs an infrastructure change.
4. Design-system and scope dependencies: `@nous-research/ui` (web dashboard) and `@nous-research/image-size` (website).
   Replace or keep.
5. `misaki` pinned to a NousResearch GitHub commit (`pyproject.toml:531`). Keep the pin or replace the package.
6. 359 catalog entries named `ocade-*` whose repo is `hermes-*`. Delete them. Renaming them to OCADE names would
   mislabel third-party plugins as ours.
7. `pm/artifact-mirror.json:2` `origin` is `https://hermes-assets.nousresearch.com`. PM mirror origin. Needs a decision
   about the artifact source, not a text rename.
8. Test-only and example hosts (`*.test`, `*.invalid`, `*.example`, `hermes.lan`). Keep as fixtures. Rename optional.
