# Rebrand residue: what is kept, and why

Companion to `docs/rebrand-audit.md`. This file lists every verification-grep match that is
intentionally left after the rename pass, the reason for each, and the decisions the owner
must make. The grep commands are the ones in audit section 7.

Scope of the pass: the Nous Portal is renamed to CARCC (not deleted); `hermes` first-party
identifiers are renamed to OCADE; the third-party `plugin-catalog` entries whose repo is a
hermes or NousResearch repository are deleted. `apps/site`, `apps/companion` and `supabase/`
are excluded.

## Kept on purpose

| Item | Where | Reason |
|---|---|---|
| Inherited licence and copyright | `legal/upstream/` (LICENSE.MIT "Nous Research") | Upstream attribution. Keep until the inherited components are removed. |
| French pronoun "nous" | `locales/fr.yaml`, `apps/desktop/src/i18n/fr*.ts`, `intro-fr.ts`, `redesign/fr.ts` (3 lines: "nous ferons", "nous en examinerons", "où nous en étions") | Lowercase pronoun ("we"), not an identifier. |
| Company name "Nous Research" | `locales/fr.yaml:6885`, LICENSE, attribution | Company, not the Portal. See owner decision 4. |
| Attribution maps | `scripts/releases/authors.py`, `authors_legacy.py` | GitHub handles such as `annguyenNous` are identities, not names. Excluded from the rename. |
| `PYTHONNOUSERSITE` | Python environment variable | CPython name. |
| `synchronous` / `asynchronous` / `SYNCHRONOUS_*` | `sqlite_support.py` and tests | Substring false positives (audit section 1). The rename uses word boundaries. |
| `nousresearch.com` host strings | About 875 lines (`tests/`, `web/`, `apps/desktop/`, `website/`, `ocade_cli/`) | Live hosts the Portal and provider catalogue still resolve to. The owner rule: keep the `*.nousresearch.com` string when a `*.carcc.com` replacement is not verified. See owner decision 2. |
| `nous/welcome` and `nous/hermes-*` model ids | Provider model catalogue, tests | Model ids served by the live Portal API. Must not change. |
| `hermes-*` and `Hermes-*` model ids, `Hermes-4.5`, `hermes_4_70b`, `carcc/hermes-*`, `Carcc/Hermes-4-70B` | Provider catalogues and tests | Upstream model ids (audit section 2d). |
| `DEFAULT_CARCC_CLIENT_ID = "hermes-cli"` | `ocade_cli/auth_constants.py:60` | OAuth client id registered on the Nous/CARCC server. Changing it needs the server side. |
| `hermes-assets`, `hermes-sandbox` (image `carcc/hermes-sandbox`), `hermes-parser`, `hermes-estree` | `pm/`, `docker/`, `pnpm-lock.yaml` | Live asset host, published image, and unrelated Meta npm packages. |
| `hermes.*` and `*.nous.test`, `*.nous.example`, `*.invalid`, `hermes.lan` | Test fixtures | Non-resolving fixture hosts (audit section 2d). |
| `hermes.carcc.com` | `scripts/sandbox/generate-e2e-matrix.mjs:144` (comment) | Mirror host not verified. See owner decision 2. |
| Nine `hermes_*` identifiers whose `ocade_*` form already exists | `hermes_agent` (229 files), `hermes_state` (156), `hermes_bot`, `hermes_plugin`, `hermes_provider`, `hermes_ops`, `hermes_hypruse`, `hermes_pair_restart_fails_bot`, `hermes_abcdefghijklmnop_bot` | The owner rule: stop on a token whose `ocade_` form exists. See owner decision 1. |
| Telegram bot names in tests | `@hermes_bot`, `OcadeSetupBot/hermes_*`, `t.me/NousOcadeBot` | Bot username fixtures. |
| Legacy read paths | `ocade_cli/providers.py` (`nous` to `carcc`), `ocade_cli/config_migrations.py` (step 57), `ocade_cli/auth.py` (`_migrate_legacy_nous_auth_keys`), `ocade_cli/auth_carcc.py` (`LEGACY_CARCC_SHARED_STORE_FILENAME = "nous_auth.json"`), `ocade_cli/env_loader.py` (`NOUS_*` mirror), desktop `RETIRED_SKINS` and `resolveAccentPick` | These read the old names on purpose. Tests: `tests/ocade_cli/test_legacy_persisted_names_migration.py`, `apps/desktop/src/themes/legacy-persisted-theme.test.ts`. |
| Third-party plugin-catalog entries (237 files kept, 281 lines) | `plugin-catalog/*.yaml` | Their `repo:` is not a hermes or NousResearch repo, so the owner rule does not delete them. They are excluded from the rename so third-party text is not relabelled. See owner decision 3. |
| `misaki` git pin | `pyproject.toml` (`NousResearch/misaki.git`), `uv.lock` | Audit section 8 item 5. Residual. |
| `@nous-research/ui`, `@nous-research/image-size` | `web/package.json`, `website/package.json`, lockfiles | Audit section 8 item 4. Lockfiles are not edited. |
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
3. **plugin-catalog text.** 237 third-party entries whose repo is not hermes or nous stay,
   with their Hermes wording (281 lines). Decide whether to keep, rewrite or delete them.
4. **"Nous Research" company and French brand text.** Kept in attribution and in
   `locales/fr.yaml:6885`. The other French brand lines now read "CARCC" and need a translator
   pass because the grammar of French brand sentences changed.
5. **Persisted-state mapping.** The legacy provider id `nous` maps to `carcc`, not to `auto`,
   as instructed. The owner should confirm that users on an old Portal login keep their
   session after migration (`auth.json` key move, `nous_auth.json` read fallback).
6. **Environment names.** `NOUS_*` env names are read through a mirror to `CARCC_*` names
   (`.env` and shell exports). Remove the mirror in the release after this one.
7. **`pm/artifact-mirror.json` origin** still points at the Nous asset host (audit item 7).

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
  approval; it was not regenerated here.

## Server-defined and persisted names kept on the Nous wire (review pass)

Reverted to the base spelling because the Portal or an on-disk format defines them:
- Response headers `x-nous-credits-*`, `x-nous-tool-pool-*`, `x-nous-refresh-token` (agent/credits_tracker.py and the header readers and fixtures).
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
