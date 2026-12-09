# Rebrand keep-list: what still says Nous or Hermes, and why

Companion to `docs/rebrand-audit.md`, which is the inventory. The audit's "delete the Portal"
plan is superseded: the owner decided the Nous Portal is renamed to OCADE, not deleted. Use this
file to check every remaining `hermes` or `nous` hit. Anything not listed here is a miss.

## 1. Rename rules applied

- `hermes` / `Hermes` / `HERMES` used as product names became `ocade` / `OCADE` / `Ocade` in
  identifiers, prose, UI text and file names.
- `nous_*`, `*_nous`, `nous-*`, `Nous*` identifiers and `NOUS_*` environment names became
  `ocade_*`, `*_ocade`, `ocade-*`, `Ocade*` and `OCADE_*`. Doubled results were collapsed
  (`OCADE_NOUS_TIMEOUT_SECONDS` became `OCADE_TIMEOUT_SECONDS`, `ocade-nous-prices.yaml` became
  `ocade-prices.yaml`).
- "Nous Portal" in UI and docs became "OCADE Managed". Other brand uses became "OCADE".
- 63 tracked paths were moved with `git mv` (commit d86f86c3).
- `NEEDS_NOUS_AUTH` (gateway reason enum) became `NEEDS_OCADE_AUTH` on both the Python and the
  desktop side. It is our own gateway contract, so the contract was regenerated (commit d90793f0).
- In French locale files, only the capitalised brand and identifier-attached keys were
  renamed. Lowercase pronouns are kept (section 3).

## 2. Kept: external contracts and third-party identity

| Item | Count (approx.) | Decision and reason |
|---|---:|---|
| Model IDs: `hermes-4`, `Hermes-4-405B`, `hermes-3`, `Hermes-4.5`, `hermes_4_70b`, `Hermes 3/4` in prose | ~240 lines | Upstream model identifiers that go to provider APIs. Must not change. |
| Provider-prefixed model IDs: `nous/hermes-4`, `nous/welcome`, `nous/<model>`, `nous-hermes-3`, `carcc/hermes-4-405b`, `openrouter/hermes3` | ~230 | Sent as model strings. Kept with the provider ID (see section 4). |
| `https://…nousresearch…` hosts and paths (`portal.`, `inference-api.`, `welcome-api.`, `telemetry.`, `staging.`, `api.`, `gateway.`, `config-config.`, `tools.`, `web-assets.`, `hermes-assets.nousresearch.com`) | ~200 | External Nous-operated services. Owner decision: keep. |
| `NousResearch/…` GitHub repos (`misaki.git`, `hermes-official-plugins`, `hermes-labs-plugins`, `hermes-nvidia`) | ~80 | Third-party or upstream. Kept pinned. |
| `hermes-assets.carcc.com`, `ocade.carcc.com` family | 25 + | `hermes-assets.carcc.com` keeps its name until the asset host is migrated (infrastructure, not code). Other `carcc.com` hosts are ours and unchanged. |
| `carcc/hermes-sandbox:desktop` image (`docker/sandbox-desktop.Dockerfile`, `plugins/computer_use/cua/__init__.py`, `.github/workflows/sandbox-image.yml`) | 4 | A published registry image. Renaming needs a registry push. |
| `github.com/Carcc/hermes-*`, `carcc/hermes-plugin-holographic` (`_HANDOFF_REPOS`) | ~15 | Repository names on GitHub. Renaming the repo, not the string, is the change. |
| `hermes.fly.dev`, `hermes.tail.ts.net`, `team.hermes.cloud`, `hermesmade.lol`, `hermes-temp-hello.serene-temple.workers.dev`, `hermes-callback.example`, `hermes-file.invalid`, `hermes.test`, `hermes.lan`, `hermes-home.invalid`, `hermes.localhost`, `hermes-webapp.test`, `hermes-assets.example.invalid` | ~50 | Third-party or fixture hosts. Kept, as the owner asked. |
| `nous.test`, `nous.example`, `nous.mine.example`, `tek@nous.test`, `api.nous.test`, `portal.example-env.nousresearch.com` | ~30 | Fixture hosts and addresses. Kept. |
| `x-nous-*` HTTP headers (`x-nous-credits-*`, `x-nous-tool-pool-*`, `x-nous-model-switch`, …) | 207 | Wire headers from the Nous-operated Portal. Renaming breaks the server contract. |
| `hermes-cli` value (`DEFAULT_OCADE_CLIENT_ID = "hermes-cli"`, `ocade_cli/auth_constants.py:60`) | 1 | OAuth client ID registered on the Nous server. Only the constant name changed. |
| `@nous-research/ui`, `@nous-research/image-size`, `@nous-research/*` imports | ~30 | Third-party npm packages. Dependency and import names kept. Our own references were renamed. |
| `hermes-parser`, `hermes-estree` | 6 (pnpm-lock) | Meta's unrelated npm packages. Lockfiles untouched. |
| Third-party plugin-catalog `repo:`, `docs_url:`, `homepage_url:`, `image:`, `sha:`, `subdir:`, `maintainer:`, `name:` values and every line with a URL | ~5,400 | The catalog lists external repos. Only prose was renamed. No entry was deleted. The `ocade-*` filenames of third-party entries were not touched. |
| `maintainer: NousResearch` (catalog) and `source: community  # … the Nous repo` | ~45 | Third-party maintainer identity. Kept. |
| Copyright lines: `Copyright © 2026 Nous Research` (Electron `main.ts`, `tauri.conf.json`, `set-exe-identity.mjs`, `apps/desktop/src/plugins/ocade-bots/LICENSE`, skill LICENSE files), `# Copyright 2025 Nous Research` in tests | ~30 | Legal attribution text. **Open question for the owner**: the copyright holder string is a company name. Whether it should become CARCC is a legal decision, so it is not changed here. |
| `Nous Research Hermes 3 & 4` in model-family text (`locales/*.yaml` key `ocade_models_not_agentic`, `ocade_cli/model_switch.py`, `agent/agent_init.py`) | ~20 | Upstream model family name, with its real attribution. Kept. |
| `legal/upstream/`, `plugins/ocade-achievements/LICENSE` (`Hermes Achievements contributors`), `scripts/releases/authors*.py` (GitHub handles such as `annguyenNous`) | — | Legal and attribution. Excluded from the rename. |
| `PYTHONNOUSERSITE`, `SYNCHRONOUS`, `synchronous`, `asynchronous`, `luminous`, `ominous` | many | Substring false positives. Not the old name. |
| `pm/artifact-mirror.json` `origin` (`hermes-assets.nousresearch.com`) | 1 | External mirror origin. Kept. |
| `scripts/ci/catalog_*.json`, `scripts/install.sh`, `scripts/install.ps1` mirror URLs | ~15 | Upstream mirrors and recorded clone errors. Kept. |

## 3. Kept: French and other natural-language text

- Lowercase French pronoun "nous" (we) in `apps/desktop/src/i18n/fr_first_run.ts:64`,
  `apps/desktop/src/i18n/intro-fr.ts:91`, `apps/desktop/src/i18n/redesign/fr.ts` ("Sur quoi
  travaillons-nous"), `locales/fr.yaml` ("où nous en étions").
- Capitalised French "Nous" was brand text and was renamed (commit 24f5d7ef). The one
  "Nous Research Hermes" model family line keeps the attribution.

## 4. Kept: persisted user state and wire values, to migrate in a follow-up

These are not renamed because a rename breaks existing installs or the Nous-operated server.
Renaming any of them needs a config migration (`_config_version` bump) and a server-side change.

| Item | Where | Migration needed |
|---|---|---|
| Provider ID `"nous"` (about 2,000 quoted occurrences; `providers.nous` keys; `nous:` store prefixes; `ocade auth add nous`; `nous/…` model prefixes) | `config.yaml`, `auth.json`, CLI, tests | Yes. A user's `provider: nous` breaks if renamed without a migration. |
| Plugin directories `plugins/model-providers/nous/`, `plugins/dashboard_auth/nous/` | Their directory name is the provider ID. Renaming the directory renames the provider. | Same as above. |
| Shared store file `nous_auth.json` | Profile directory on disk | Yes. Renaming logs users out. |
| Theme ID `nous` (`apps/desktop/src/themes/accents.ts:24`, `apps/shared/src/theme-presets.ts`) and the `--shadow-nous`/`--stroke-nous` CSS variables | User settings store the theme ID | Yes for the theme ID. The CSS variables are internal and could be renamed. |
| `nous/welcome` free-tier model | Sent to the Portal | Server contract. |
| `"x-nous-*"` HTTP headers | Portal response headers | Server contract. |

Env names: `NOUS_API_KEY`, `NOUS_INFERENCE_BASE_URL`, `NOUS_PORTAL_BASE_URL`, `NOUS_BASE_URL`,
`NOUS_IMAGE_MODEL` and the `OCADE_NOUS_*` tunables were renamed to `OCADE_*` as the owner asked.
Users with these variables set in `.env` or the shell must rename them. There is no fallback.

## 5. Verification status (after commit 10dff140)

| Check | Result |
|---|---|
| `git grep -w hermes` outside catalog/legal, excluding model IDs and URLs | Remaining hits are all the kept categories in section 2. |
| `git grep -w nous` outside catalog/legal | Remaining hits: provider ID and persisted values (section 4), `x-nous-*` headers, `nousresearch` hosts, `@nous-research/*`, fixture hosts. |
| `NOUS_`/`HERMES_` env names | None left except the legal and docs references. |
| Tracked paths containing `nous`/`hermes` | 4: the two provider plugin directories (section 4). |
| Prompt-surface snapshot | Regenerated in commit 068d0df1, differs only in `surfaces.json` token counts. Needs ocade-core approval before merge. |
| Gateway contract | Regenerated in d90793f0. |

## 6. Open decisions for the owner

1. Persisted provider ID `nous`, its plugin directories, `nous_auth.json`, theme ID `nous`, and
   `NOUS_*` user env vars (section 4). Decide whether to migrate now with `_config_version`, or
   keep the old values until a migration lands.
2. Copyright holder string "Nous Research" in legal text (section 2).
3. Whether `hermes-assets.carcc.com` and `carcc/hermes-sandbox` get infrastructure renames.
4. Whether the `ocade-*` catalog filenames of third-party `hermes-*` repos should be re-filed.
   Currently kept as is, as the owner asked.
