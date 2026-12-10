# Release runbook

Scope: how the companion installer is built, signed and uploaded; where release objects land in R2; how clients reach the update feed; rollback; and the launch order.

Baseline: `claude/cool-carson-2yhcaz` at `baf5e195`. Every citation is `file:line` in that tree. Nothing here was run or pushed.

Markers:
- **existing**: the step is in the cited workflow line today.
- **to-add**: the step is not in the repo. It must exist before launch.
- **verify**: the repo's current behaviour depends on a value outside the repo (a repository variable or secret).

Out of scope: Windows Authenticode signing and Apple notarization. The companion currently has no signing step on any platform.

---

## 1. Companion installer

### 1.1 What exists

- Source: `apps/companion/` (package `companion`, last change `c97dcca7`).
- Build script: `apps/companion/build.py`. It runs PyInstaller `--onefile`, name `ocade-companion` (`build.py:17`), output `apps/companion/dist/` (`build.py:27-38`). `--windowed` is added on Windows and macOS only (`build.py:36-37`).
- CI: `.github/workflows/companion-matrix.yml`, triggers `pull_request` and `workflow_dispatch` only (`companion-matrix.yml:7-9`).
  - Tests run on ubuntu, windows and macos (`companion-matrix.yml:15-17`).
  - The build step is `build.py --dry-run` (`companion-matrix.yml:61-70`). It prints the PyInstaller command and builds nothing.
  - `upload-artifact` uploads `apps/companion/dist` for 7 days with `if-no-files-found: ignore` (`companion-matrix.yml:73-79`). Because nothing is built, the upload is empty.
  - The header states that signed installers and notarization are not covered (`companion-matrix.yml:1-4`).

### 1.2 Per platform

| Platform | Build | Signing | Status |
|---|---|---|---|
| Linux (x64, arm64) | none in CI (dry-run only) | none in repo | to-add: real build, packaging format, and a decision on signing |
| Windows | none in CI (dry-run only) | out of scope | to-add: real build; Authenticode out of scope |
| macOS | none in CI (dry-run only) | out of scope | to-add: real build; notarization out of scope |

### 1.3 Not wired to any release

- `canary-release.yml` and `stable-release.yml` contain no companion reference. A grep for `companion`, `apps/companion` and `ocade-companion` returns only `companion-matrix.yml`.
- `apps/desktop/` (including `electron-builder.config.cjs`) and `bootstrap-installer*.yml` do not reference `apps/companion`.
- Result: no companion artifact reaches a release channel. Every companion step below is to-add.

### 1.4 Upload (to-add)

- Recommended key prefix: `releases/companion/<version>/`. This prefix is outside all three prune selectors in `scripts/releases/r2.py` (see section 2.3). The `canary` date regex (`r2.py:1145-1148`) matches only canary stamps, so the key must not embed one.
- Use a conditional PUT with `If-None-Match: *` for each versioned object. The generic PUT path has no overwrite guard. The only conditional PUT is the immutable branch for `releases/tag/` darwin artifacts (`r2.py:810-812`, `r2.py:1524-1528`).
- Cache policy: `cache_control_for` (`r2.py:692`) returns `None` for this prefix. Add a rule if the companion needs one.
- Gate the upload job behind `publication` (`stable-release.yml:805-822`) so a failed release never leaves a companion behind.

---

## 2. Where artifacts are uploaded

### 2.1 Bucket

- The bucket is `vars.CLOUDFLARE_R2_BUCKET` (`stable-release.yml:378`, `:414`, `:440`, and in `publish-canary` at `:633-637`). **verify** that the repository variable is `ocade-releases`. The string appears only in tests and fixtures (for example `tests/scripts/test_release_r2.py:71`), not in any workflow.
- Credentials: `CLOUDFLARE_R2_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, all in the `release-signing` environment (`stable-release.yml:599-637`, `canary-release.yml:72`).
- Public origin: `vars.CLOUDFLARE_R2_PUBLIC_URL` (`stable-release.yml:637`).

### 2.2 Write operations

- Uploads are PUT (`r2.py:798-824`). Server-side copies are PUT with `x-amz-copy-source` (`r2.py:891-900`).
- Channel advancement is in `scripts/releases/channel_releases.py`. Its CLI accepts only role `canary` (`channel_releases.py:470`), and the canary job invokes it at `stable-release.yml:658`.
- Stable head: `advance_stable` (`channel_releases.py:237`) and `promote_stable_feeds` (`channel_releases.py:260`). Stable promotion runs in the publication pass (`stable-release.yml:805-822`, `stable-release.yml:947`, and `stable-release-publication.yml:80`).

### 2.3 Deletes (conflict with "additive only, never delete")

The task policy is additive only. The bucket already deletes objects:

- `canary-release.yml:98-100` runs `r2 prune-canaries --keep-days 14` daily (`canary-release.yml:3`, cron at `:26`). The `prune` job is in `release-signing` (`canary-release.yml:72`).
- `canary-release.yml:93` runs `release.py --prune-canaries` in the same job.
- The DELETE call is `r2.py:1465-1470`, inside `prune()` (`r2.py:1350`).

The three selectors in `prune()`:

| Selector | Matches | Companion prefix `releases/companion/` |
|---|---|---|
| `canary_doomed_keys` (`r2.py:1173`) | keys containing a canary stamp (`r2.py:1145-1148`) | not matched unless the key contains a canary stamp |
| `stale_feed_bundle_keys` (`r2.py:1227`) | `.msix`/`.msixbundle` under a `/canary` feed dir only | not matched |
| `commit_doomed_keys` (`r2.py:1158`) | `releases/commit/` only | not matched |

Result: a companion key in `releases/companion/<version>/` is outside all three selectors. The existing deletes do not touch it, provided the key has no canary stamp. Nothing else protects it. The runbook does not claim the bucket is append-only.

Decision needed (to-add): either the `release-signing` prune is exempted from stable prefixes by an explicit allowlist, or the policy is relaxed to "delete only canary-stamped keys". Until then, "never delete" is not an enforced property.

### 2.4 Versioned vs mutable

- Versioned objects (`releases/tag/`, `releases/channel-builds/`, `releases/termux/.../pool/`) are immutable by intent.
- Mutable pointers (the feed YAML, `releases/channels/*.json`, `releases/canary/release-candidates.json`) are replaced in place. Only these small objects change. `releases/channels/` is `no-store` (`r2.py:696-697`).

---

## 3. Update feed reference

- The feed origin is `CLOUDFLARE_R2_PUBLIC_URL`. It must be a canonical `https` base with no credentials, query or fragment (`apps/desktop/update-feed.cjs:44-57`).
- The origin is baked into `app-update.yml` at build time and trusted by every installed client for that build's life (`update-feed.cjs`, comment above `feedBaseUrl`). Changing the origin in a later release does not move already-installed clients.
- Feed layout:
  - macOS: `releases/darwin/<channel>/<channel>-mac.yml` (`update-feed.cjs:14-21`).
  - Linux: `releases/linux/<channel>/<channel>-linux[-arch].yml` (`update-feed.cjs:27-35`).
  - Windows: `releases/win32/stable/stable.appinstaller` (test fixture `tests/scripts/test_release_artifacts.py:400`).
  - Canary candidate pointer: `releases/canary/release-candidates.json` (`r2.py:1413`).
- Linux diagnostic feeds publish only after the canary (`stable-release.yml:676-716`). Linux stable feeds are promoted only after the sequencer has published the release (`stable-release.yml:722-723`).
- Companion: no update feed exists. to-add if the companion self-updates.

---

## 4. Rollback

No rollback workflow or script exists. Searching `.github/workflows` and `scripts/releases` for `rollback`, `revert` and `roll back` finds nothing relevant.

Existing controls that a rollback would rely on:

- Publication is ordered and gated. The `publication` job (`stable-release.yml:805-822`) requires acceptance, docker, bundles, canary and commit to succeed.
- A red stable run reruns its failed jobs through `stable-release-publication.yml` (`:11-12`, `:13-15`).
- Docker `stable`/`latest` aliases move only in the ordered publication pass (`docker.yml:16`, `stable-release.yml:932-947`). `promote-canary` is at `stable-release.yml:875`.
- `publish_release` replaces the stable head "after the first bundled one" (`channel_releases.py:455`). Whether that code can repoint the head to an older release is **verify**: it is not documented or tested for that purpose.

To-add:

1. A documented procedure to repoint the stable head to the last good tag, then re-promote the feeds and move the Docker alias to the prior digest.
2. Clients on a newer build will not take an older feed entry unless `allowDowngrade` is set. The repo sets `allowDowngrade = false` in tests (`apps/desktop/electron/updater/mac-client.test.ts:61,77`). Confirm the production updater config before relying on rollback reaching installed clients.
3. A rollback drill in CI or a staging bucket.

---

## 5. Launch order

Each step is marked existing or to-add. Citations are the workflow line that invokes the step.

1. **Verify config** (verify). Confirm `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_R2_PUBLIC_URL` and the `release-signing` secrets. The public URL must pass `feedBaseUrl` (`update-feed.cjs:44-57`). Used at `stable-release.yml:378-440`.
2. **Real companion build** (to-add). Replace the dry-run at `companion-matrix.yml:61-70` with a build, or add a release job. Output: a per-platform binary.
3. **Packaging and signing decisions** (to-add). Pick the Linux package format and decide on Linux signing. Windows Authenticode and Apple notarization are out of scope.
4. **Companion upload job** (to-add). Additive PUT to `releases/companion/<version>/` with `If-None-Match: *`, gated behind `publication` (`stable-release.yml:805-822`).
5. **Resolve the prune conflict** (to-add). Exempt stable prefixes from `prune()`, or document the delete policy (section 2.3). This must be decided before the first stable release (`canary-release.yml:98-100`).
6. **Canary run** (existing). `canary-release.yml` daily at `:26`, or `workflow_dispatch` with `require_green` at `:27-32`. It dispatches Stable Release on a `canary.<stamp>` tag (`canary-release.yml:14-16`). Publication: `stable-release.yml:599-675`, `channel_releases canary` at `:658`.
7. **Canary smoke** (existing, by hand). Fetch `releases/canary/release-candidates.json` and the darwin and Linux canary feeds from `CLOUDFLARE_R2_PUBLIC_URL`.
8. **Stable dispatch** (existing). `stable-release.yml` `workflow_dispatch` at `:20`, with an `rc.N-vX.Y.Z` tag.
9. **Admission and candidates** (existing). `admit` at `:50`; candidate builds at `:179-345`; `candidate-manifest` at `:417`; `acceptance` at `:529`.
10. **Publication** (existing). `publish-docker` at `:561`, `publish-bundles` at `:575-597`, `publication` at `:805-822`, sequencer at `:947`.
11. **Sequencer and feed promotion** (existing). `stable-release-publication.yml` `workflow_run` at `:13-15`; sequencer at `:80`; feed promotion at `stable-release.yml:722-723`.
12. **Companion upload** (to-add, after step 4).
13. **Site deploy** (existing). `deploy-site.yml` runs on `release: published` (`:5-6`). The docker `release` trigger was removed on purpose (`docker.yml:13-16`).
14. **Rollback drill** (to-add, section 4).

---

## Open items

- Verify `CLOUDFLARE_R2_BUCKET` is `ocade-releases`.
- Decide the prune policy versus "additive only".
- Build the companion for real.
- Document or build a rollback path.
- Confirm the production updater's downgrade behaviour.
