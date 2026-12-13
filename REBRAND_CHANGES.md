# Rebrand change log

Scope of this pass: README*.md, website/docs (text), ocade_cli user-facing strings, package
names, and the prompt-surface snapshot. Owners of other areas are listed under "Pending".

## Changed

| Category | Where | Notes |
|---|---|---|
| Repository references `Carcc/ocade-agent` -> `CARCC-OCADE/OCADE-AGI` | README*.md, website/docs (30 files, 198 occurrences) | Matches the `origin` remote and the repo name used by scripts/ and .github/. |
| Urdu README product name `ہرمیس` -> `OCADE` | README.ur-pk.md (8 occurrences) | Product name only; Latin `OCADE` already used in the same file. |
| Example hostnames that match the compose container names | website/docs/user-guide/egress/network-isolation.md (`ocade-dashboard`), website/docs/user-guide/docker.md (`ocade`) | docker-compose.yml names the containers `ocade` and `ocade-dashboard`. |
| Anchor for the egress CLI heading | website/docs/developer-guide/egress-internals.md | Heading is now `ocade egress`, so the anchor is `#ocade-egress`. |
| User-visible GitHub links | ocade_cli/banner.py (release URL), ocade_cli/debug.py (Issues URL) | Display strings only. |
| Prompt-surface manifest token counts | tests/fixtures/prompt_surface/surfaces.json | Re-rendered with the project test interpreter. Prompt text and tools[] are byte-identical; only the token estimates moved. Committed snapshot was stale on this base (test_prompt_surface failed). Needs ocade-core approval. |

## Kept (deliberate)

| Category | Reason |
|---|---|
| `Nous Portal`, `portal.nousresearch.com`, `nousresearch.com/*` links, `nous` provider slug, Nous account sign-in, Tool Gateway | Provider/service identity and live domains. Functional, and the code uses the same names. |
| Hermes model IDs and families (`carcc/hermes-4-405b`, `Hermes-4-70B`, `nous-hermes-3`, "Hermes 4" notes) | Model identifiers. |
| Docker image `carcc/hermes-sandbox`, host `hermes-assets.carcc.com`, plugin repos `Carcc/hermes-official-plugins`, `Carcc/hermes-labs-plugins`, `hermes-*` plugin names | External artifacts and repos not verified as renamed. |
| npm packages `@nous-research/ui`, `@nous-research/image-size` (web/, website/) | Third-party dependency names. |
| `ocade_cli/anon_auth.py` match string "serves anonymous hermes agent accounts only" | Matches the external gateway's protocol error text. |
| "Nous Research Hermes 3 & 4" warning in ocade_cli/model_switch.py and locales/*.yaml | Model vendor/family naming. |
| `HERMES_*` env var names, `hermes_cli`-style identifiers, example hostnames such as `hermes-events`, `dashboard.example.com/hermes` | Config/code identifiers. Renaming them is outside this scope and needs its own review (no new OCADE_* renames here). |
| `LICENSE`, `legal/`, `PROPRIETARY_SCOPE.md`, MIT copyright line | Legal text, not to be touched. |
| Upstream third-party doc URLs (Honcho, Hindsight, Supermemory) with `/hermes` paths | Upstream URLs we do not control. |

## Pending (outside owned paths, recorded for owners)

- **DocSearch removal (not done here):** `website/docusaurus.config.ts` (Algolia DocSearch block, ~lines 293-305), `website/src/css/custom.css` (`.DocSearch-Button`, ~line 255), `website/scripts/check-live-search.mjs`, `.github/workflows/docs-search-monitor.yml`. Owned-index provisioning is **pending**; the current index is an inherited external resource.
- **DocSearch mentions in root reports** (`SECRET_SCAN_REVIEW.md`, `PRODUCTION_READINESS_REPORT.md`): not in owned paths.
- **Repo URL in translations:** resolved, see the section below.
- **Update/release machinery:** `.github/workflows/docker.yml` still names the image `carcc/ocade-agent` (published container image, not a repo URL; changing it renames the published image). The updater allowlist (`ocade_cli/update_cmd_git.py`) already lists only `CARCC-OCADE/OCADE-AGI` and needed no change. See the section below for the rest.
- **Code identifiers and `hermes` strings** in agent/, gateway/, tools/, tests/, apps/desktop/, ui-tui/: owned by other areas.

## Second pass: obsolete repo references and DocSearch wording

Scope: the named files only. Each item below is a comment, a docs example or a fallback name; nothing
functional that a live service or a published artifact depends on.

### Changed

| File | Change |
|---|---|
| `gateway/session_context.py` (line 275) | Issue reference `Carcc/ocade-agent#53027, #63142` -> `CARCC-OCADE/OCADE-AGI#...` (comment). |
| `plugins/platforms/telegram/adapter.py` (lines 329, 338) | Issue references `Carcc/ocade-agent#59614`, `#66377` -> `CARCC-OCADE/OCADE-AGI#...` (comments). |
| `website/i18n/zh-Hans/.../user-guide/skills/optional/devops/devops-watchers.md` (line 84) | `--repo Carcc/ocade-agent` -> `--repo CARCC-OCADE/OCADE-AGI`. The file had one occurrence, not the six the first-pass note estimated. |
| `ocade_cli/update_cmd_zip.py` (`_extracted_root`, ZIP temp name) | GitHub archive folder prefix `ocade-agent-<branch>` -> `OCADE-AGI-<branch>`, matching the repository name GitHub uses for the archive. The existing first-directory fallback is unchanged. Download URL already pointed at `CARCC-OCADE/OCADE-AGI`. |
| `website/docusaurus.config.ts` (comments, lines ~293-297) | "Algolia DocSearch (replaces ...)" and "... their first result; DocSearch" -> "Algolia search". Comments only. |

### Kept (deliberate)

| File | Reason |
|---|---|
| `website/src/css/custom.css` (`.DocSearch-Button`) | Class emitted by the DocSearch component's DOM. Renaming it removes the button styling. |
| `website/scripts/check-live-search.mjs` (`.DocSearch-Input`, `.DocSearch-Button`, `.DocSearch-Hit`, `.DocSearch-Modal`) | Selectors for the same component. The probe would fail on every run. |
| `website/docusaurus.config.ts` `algolia` block, `indexName: 'hermes docs'` | The live search config and index are an inherited external resource (see the first-pass Pending note). Removing the block removes docs search. |
| `.github/workflows/docs-search-monitor.yml` | Keep. It needs no DocSearch key from repo secrets: the probe reads the Algolia credentials from the deployed bundle. It runs without any new configuration. |
| `ocade_cli/debug.py` (`--nous`, `_NOUS_BUNDLE_FORMAT`, Nous-S3 upload, "Nous Portal Support" link) | Name of a live diagnostics service and its CLI flag, and a Nous Portal domain (kept by rule). Renaming the flag is a CLI change. `_USER_AGENT = "ocade-agent/debug-share"` is a user-agent string, not a repo reference; left as is. |
| `ocade_cli/update_cmd*.py` `ocade-agent.carcc.com` docs links | Docs domain, not a repo URL. |
| `.github/workflows/docker.yml` `carcc/ocade-agent` image name | Published container image name. Changing it renames the image. |
| `Discord https://discord.gg/Carcc` (`ocade_cli/debug.py`) | CARCC community invite, not the old repo. |
| `legal/`, `LICENSE`, MIT and third-party copyright lines | Legal text. Untouched. |
