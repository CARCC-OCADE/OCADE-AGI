# OCADE licence inventory

Status: inventory only. Nothing was deleted, relicensed or rewritten in this pass. The new proprietary licence is drafted separately in `docs/licence-proprietary-draft.md` (DRAFT, not applied).

Base: `claude/cool-carson-2yhcaz` at `baf5e195`, branch `docs/licence-inventory`.

Scope: every tracked file outside `legal/upstream/` that is a LICENSE, COPYING, NOTICE, ATTRIBUTION, PASSKEY-LICENSE or OFL file, carries a licence or copyright header or attribution, or declares a licence in a SKILL.md frontmatter or a package manifest. Paths under `apps/`, `supabase/`, `plugin-catalog/` and nous/hermes-named paths were read-only for this pass (see section 6). `apps/companion/` was added later and is inventoried in section 9.

## Owner classes

- **OCADE-owned**: original OCADE/CARCC work. Its licence statement is obsolete and is replaced in the later pass.
- **inherited**: third-party or upstream work. It keeps its own licence and is never relicensed by the OCADE proprietary notice.
- **unverified**: a licence is declared but the author is not identified. Kept as-is until the owner confirms provenance.

## Summary

| Class | Licence and notice files (section 1) | Headers and attributions (section 2) | Statements and manifests (sections 3-4) | SKILL.md declarations (section 8) |
|---|---|---|---|---|
| OCADE-owned | 2 | 0 | 9 | 33 |
| inherited | 18 | 23 | 0 | 147 |
| unverified | 0 | 0 | 0 | 5 |

Excluded by instruction (section 6): 3 licence files under `apps/` plus `legal/upstream/LICENSE.MIT`. `apps/companion/` has no licence files and is covered in section 9.

## 1. Licence and notice files

| Path | Owner class | Action |
|---|---|---|
| `LICENSE` | OCADE-owned | Replace with the new proprietary text in the later pass. This is a rewrite, not a deletion. It is already a scoped proprietary notice (see section 7, item 1). |
| `PROPRIETARY_SCOPE.md` | OCADE-owned | Named by `LICENSE` and by `pyproject.toml` `license-files`. Update or retire together with the new licence. |
| `plugins/ocade-achievements/LICENSE` | inherited | Keep. MIT, holder "Hermes Achievements contributors" (section 7, item 6). |
| `plugins/security-guidance/LICENSE` | inherited | Keep. Apache-2.0, Anthropic upstream. |
| `plugins/security-guidance/NOTICE` | inherited | Keep. Attribution for the forked Anthropic `patterns.py`. |
| `scripts/whatsapp-bridge/PASSKEY-LICENSE` | inherited | Keep. MIT, Rajeh Taher / WhiskeySockets (Baileys). |
| `skills/creative/humanizer/LICENSE` | inherited | Keep. MIT, Siqi Chen. |
| `skills/productivity/pdf/LICENSE` | inherited | Keep. MIT, Nous Research. |
| `skills/productivity/microsoft-office/LICENSE` | inherited | Keep. MIT, Nous Research. |
| `optional-skills/creative/ai-presenter-video/LICENSE` | inherited | Keep. MIT, lanshu. |
| `optional-skills/creative/anatomy/LICENSE.txt` | inherited | Keep. MIT, Ryan. |
| `optional-skills/creative/auteur/LICENSE` | inherited | Keep. MIT, agiwhitelist (upstream snapshot). |
| `optional-skills/creative/dream-loop/LICENSE.txt` | inherited | Keep. MIT, Anshu Chimala. |
| `optional-skills/creative/ip-as-logo/LICENSE` | inherited | Keep. MIT, s1dashu (upstream snapshot). |
| `optional-skills/creative/mono-color/LICENSE.txt` | inherited | Keep. MIT, Yan Liu. |
| `optional-skills/creative/system-atlas/LICENSE.txt` | inherited | Keep. MIT, Harshyt Goel. |
| `optional-skills/creative/pixel-art/ATTRIBUTION.md` | inherited | Keep. Attribution for the pixel-art-studio MIT palette. |
| `optional-skills/software-development/ast-grep/LICENSE` | inherited | Keep. MIT, Yeongyu Kim. |
| `optional-skills/software-development/pr-lens/LICENSE.txt` | inherited | Keep. MIT, Coldtea AI. |
| `optional-skills/web-development/scrollcraft/LICENSE.txt` | inherited | Keep. MIT, Nate Herk. |

## 2. Licence headers and inline attributions

| Path | Owner class | Action |
|---|---|---|
| `plugins/security-guidance/patterns.py` | inherited | Keep header. Apache-2.0, Anthropic PBC. |
| `plugins/security-guidance/README.md` (lines 84-85) | inherited | Keep. Attribution text. |
| `scripts/whatsapp-bridge/passkey_crypto.js` (line 1) | inherited | Keep. Adapted from Baileys PR #2689 (MIT). |
| `scripts/whatsapp-bridge/passkey_flow.js` (line 1) | inherited | Keep. Adapted from Baileys PR #2689 (MIT). |
| `optional-skills/research/llm-wiki/references/typed-graph.md` (lines 157-161) | inherited | Keep. Embedded MIT text, codejunkie99. |
| `optional-skills/creative/pixel-art/scripts/palettes.py` (line 3) | inherited | Keep. Attribution comment. |
| `website/docs/user-guide/skills/optional/software-development/software-development-pr-lens.md` (line 160) | inherited | Keep. Generated doc copy of the pr-lens attribution. |
| `optional-skills/research/research-paper-writing/templates/aaai2026/aaai2026.bst` | inherited | Keep. LaTeX Project Public License (LPPL). |
| `.../templates/acl/acl_natbib.bst` | inherited | Keep. LPPL. |
| `.../templates/colm2025/colm2025_conference.bst` | inherited | Keep. LPPL. |
| `.../templates/colm2025/fancyhdr.sty` | inherited | Keep. LPPL. |
| `.../templates/colm2025/natbib.sty` | inherited | Keep. LPPL. |
| `.../templates/iclr2026/fancyhdr.sty` | inherited | Keep. LPPL. |
| `.../templates/iclr2026/iclr2026_conference.bst` | inherited | Keep. LPPL. |
| `.../templates/iclr2026/natbib.sty` | inherited | Keep. LPPL. |
| `.../templates/icml2026/fancyhdr.sty` | inherited | Keep. LPPL. |
| `.../templates/icml2026/icml2026.bst` | inherited | Keep. LPPL. |
| `tests/agent/test_auxiliary_pool_error_context.py` | inherited | Keep header. Header says Nous Research, Apache-2.0; conflicts with the MIT upstream licence (section 7, item 4). |
| `tests/agent/test_pool_reset_stale_writer.py` | inherited | Keep header. Same as above. |
| `tests/agent/test_pool_revert_after_cooldown.py` | inherited | Keep header. Same as above. |
| `tests/agent/test_pool_rotation_endpoint_veto.py` | inherited | Keep header. Same as above. |
| `tests/agent/test_restore_primary_pool_reselect.py` | inherited | Keep header. Same as above. |
| `ui-tui/packages/ocade-ink/src/ink/` and `ui-tui/packages/ocade-ink/src/native-ts/yoga-layout/` | inherited | Suspected derivative of Ink and Yoga (both MIT). No licence file or attribution in tree. Owner to confirm upstream and add notice (section 7, item 5). |

LPPL templates are under `optional-skills/research/research-paper-writing/templates/`. Their prefix is shortened in the table above.

## 3. Package manifests

Scanned: every tracked `package.json` and `pyproject.toml` (17 files, including `apps/`). Read-only.

Manifests with an OCADE licence field:

| Path | Field | Owner class | Action |
|---|---|---|---|
| `package.json` (line 23) | `"license": "SEE LICENSE IN LICENSE"` | OCADE-owned | Update identifier when the new licence lands. Points at `LICENSE`. |
| `pyproject.toml` (line 33) | `license = "LicenseRef-OCADE-Proprietary AND MIT"` | OCADE-owned | Update expression when the new licence lands. |

Manifests with a Nous licence field: none. The Nous-named entries are dependencies, not licences, and are not listed as licence fields: `web/package.json` (`@nous-research/ui`), `website/package.json` (`@nous-research/image-size`), `pyproject.toml` line 531 (git dependency on NousResearch/misaki, pinned by SHA).

All other manifests declare no `license` field: the other 15 `package.json` and `pyproject.toml` files, including `apps/companion/pyproject.toml` and `pm/pyproject.toml`.

## 4. Licence statements (not files)

| Path | Owner class | Action |
|---|---|---|
| `CONTRIBUTING.md` (line 1093) | OCADE-owned | Says contributions are MIT under `LICENSE`. Contradicts the proprietary `LICENSE`. Rewrite in the later pass. |
| `CONTRIBUTING.es.md` (line 586) | OCADE-owned | Same clause, Spanish. Rewrite in the later pass. |
| `website/docs/developer-guide/contributing.md` (line 481) | OCADE-owned | Same clause, docs mirror. Rewrite in the later pass. |
| `website/docusaurus.config.ts` (line 467) | OCADE-owned | Footer copyright (CARCC, all rights reserved). Review wording in the later pass. |
| `pyproject.toml` (line 35) | OCADE-owned | `license-files` lists `LICENSE`, `legal/upstream/LICENSE.MIT`, `PROPRIETARY_SCOPE.md`. Breaks if `LICENSE` is removed rather than rewritten. |
| `tests/docker/test_license_file_present.py` (lines 12-25) | OCADE-owned | Asserts `/opt/ocade/LICENSE` exists in the built image. Breaks on removal or rename. Keep the file name. |
| `tests/e2e/core/upgrade/test_upgrade_path.py` (line 660) | OCADE-owned | Expects `LICENSE` to be present and unchanged across upgrade. Breaks on removal. |

Sample text, no action: `CONTRIBUTING.md` (line 526) and `CONTRIBUTING.es.md` (line 333) show `license: MIT` inside a skill-frontmatter example. These are not declarations.

Test fixtures that write their own `LICENSE` (`tests/pm/test_pnpm_package.py`, `tests/pm/test_workspace_build_inputs.py`, `tests/tools/test_skills_hub.py`, `tests/tools/test_skill_bundle_provenance.py`) do not depend on the root file and need no change.

## 5. What breaks when the root LICENSE is replaced

Replacing the file body keeps the path valid. The upgrade test compares the file across upgrades, so its expectation must be re-checked in the later pass. Deleting or renaming the file breaks:

1. `pyproject.toml` `license-files` (line 35), which fails the package build.
2. `tests/docker/test_license_file_present.py`.
3. `tests/e2e/core/upgrade/test_upgrade_path.py` (line 660).
4. `package.json` `"license": "SEE LICENSE IN LICENSE"` resolves to a missing file.

`Dockerfile` has no explicit `LICENSE` reference. The file reaches the image through the repository copy.

## 6. Excluded by instruction (read only, not touched)

| Path | Owner class | Action |
|---|---|---|
| `legal/upstream/LICENSE.MIT` | inherited | Nous Research MIT, 2025. The only file in `legal/upstream/`. Referenced by `pyproject.toml` and the draft. |
| `apps/desktop/src/plugins/ocade-bots/LICENSE` | inherited | MIT, Nous Research, 2026. Excluded path. Owner to confirm. |
| `apps/desktop/src/fonts/MonaSans-OFL.txt` | inherited | SIL OFL 1.1, Mona Sans Project Authors. Excluded path. |
| `apps/desktop/src/fonts/Oswald-OFL.txt` | inherited | SIL OFL 1.1, Oswald Project Authors. Excluded path. |
| `apps/desktop/scripts/before-pack.mjs` (line 15) | OCADE-owned | Comment mentions `LICENSE.electron.txt`. No code dependency found. Excluded path. |
| `plugin-catalog/*.yaml` | n/a | Matches "licence" in text only. Not inspected further. |
| `supabase/` | n/a | No licence files found. |
| nous/hermes-named paths | n/a | No licence or notice files among them. Code and tests only. |

## 7. Gaps and conflicts for the owner

1. **Root `LICENSE` is already a proprietary notice**, titled "OCADE PROPRIETARY LICENSE", scoped by `PROPRIETARY_SCOPE.md`, and it states that the repository is not exclusively proprietary. This pass classes it as OCADE-owned and to be replaced, as instructed. The owner should decide whether the later pass rewrites this text or keeps it.
2. **Contributor clause contradicts the root licence** (section 4). Contributions are said to be MIT under `LICENSE`.
3. **`pyproject.toml` licence expression** `LicenseRef-OCADE-Proprietary AND MIT` is consistent with `LICENSE` section 3 but needs review once the new text lands.
4. **Nous Apache-2.0 headers** on five `tests/agent/` files conflict with the MIT text in `legal/upstream/LICENSE.MIT`. Kept unchanged; owner to resolve.
5. **`ui-tui/packages/ocade-ink`** looks like a derivative of Ink and Yoga (both MIT). It has no licence file and no attribution. This is a gap to record, not a fix to make in this pass.
6. **`plugins/ocade-achievements/LICENSE`** names "Hermes Achievements contributors" rather than a person. Provenance check needed.
7. **`legal/upstream/` holds only `LICENSE.MIT`.** The inherited components in sections 1 and 2 keep their licences in their own folders. Nothing is copied into `legal/upstream/`.
8. **`ocade-skill-authoring/SKILL.md`** declares `license: MIT` at line 6. Line 62 is a template example in the body, not a second declaration.
9. **Author lines are not reliable provenance.** `skills/productivity/pdf` and `skills/productivity/microsoft-office` name CARCC as author but bundle a Nous Research MIT LICENSE. They are reclassed as inherited. The other 33 OCADE-owned skills need owner confirmation that they were not imported from upstream under a rewritten author line (section 8).

## 8. SKILL.md licence declarations

Source: the `license:` frontmatter line in every `skills/**/SKILL.md` and `optional-skills/**/SKILL.md` (185 files). Class comes from the `author:` line, with one override:

- **OCADE-owned**: author is exactly `OCADE`, `CARCC`, or `OCADE (CARCC)`, and nothing else in the file or its folder names a third party (33 files).
- **unverified**: author is `community` (5 files).
- **inherited**: any other author, including third-party names and OCADE co-credits such as `Teknium + OCADE` or `OCADE (adapted from obra/superpowers)` (147 files). This includes `skills/productivity/pdf` and `skills/productivity/microsoft-office`, which name CARCC as author but bundle a LICENSE from Nous Research.

Provenance checks run on the OCADE-owned rows:

- `git log -p -G'^author:'` over all 185 files shows only added `author:` lines and no removed ones. The repo has 21 commits, and the root commit `6ca525da` (baseline import) is the first entry. History therefore cannot show whether author lines were rewritten before that import. The OCADE-owned rows rest on the author line plus the absence of third-party markers, not on proof of origin.
- `docs/rebrand-audit.md` does not record any rewrite of skill author lines.
- A grep of the 33 OCADE-owned files found no Nous, Hermes or Teknium attribution. `optional-skills/research/llm-wiki/SKILL.md` credits Andrej Karpathy's LLM Wiki pattern as an idea. No copied text was found.

A frontmatter `license: MIT` is not treated as proof of ownership. Every licence value in this section is MIT or Apache-2.0.

| Path | License value | Author line | Owner class | Action |
|---|---|---|---|---|
| `skills/apple/apple-notes/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/apple/apple-reminders/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/apple/findmy/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/apple/imessage/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/autonomous-ai-agents/claude-code/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `skills/autonomous-ai-agents/codex/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/autonomous-ai-agents/computer-use/SKILL.md` | MIT | Francesco Bonacci (f-trycua), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/autonomous-ai-agents/ocade/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `skills/creative/architecture-diagram/SKILL.md` | MIT | Cocoon AI (hello@cocoon-ai.com), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/creative/ascii-video/SKILL.md` | MIT | SHL0MS, OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/creative/baoyu-infographic/SKILL.md` | MIT | 宝玉 (JimLiu) | inherited | Keep; third-party author; do not relicense |
| `skills/creative/claude-design/SKILL.md` | MIT | BadTechBandit | inherited | Keep; third-party author; do not relicense |
| `skills/creative/humanizer/SKILL.md` | MIT | Siqi Chen (@blader, ), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/creative/manim-video/SKILL.md` | MIT | SHL0MS, OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/creative/p5js/SKILL.md` | MIT | SHL0MS, OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/creative/popular-web-designs/SKILL.md` | MIT | OCADE + Teknium (design systems sourced from VoltAgent/awesome-design-md) | inherited | Keep; third-party author; do not relicense |
| `skills/creative/songwriting-and-ai-music/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/devops/sdlc-review/SKILL.md` | MIT | Jakub Wolniewicz (@frizikk) + OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/email/email-inbox-triage/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/email/himalaya/SKILL.md` | MIT | community | unverified | Keep; provenance unverified, owner to confirm |
| `skills/media/youtube-content/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/note-taking/obsidian/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/document-to-action-items/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/google-workspace/SKILL.md` | MIT | CARCC | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/productivity/maps/SKILL.md` | MIT | Mibayy | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/meeting-action-items/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/microsoft-office/SKILL.md` | MIT | CARCC | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/pdf/SKILL.md` | MIT | CARCC | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/product-price-monitor/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/teams-meeting-pipeline/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `skills/productivity/weekly-review-planning/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/research/arxiv/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/research/competitor-news-monitor/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/research/grounded-citations/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `skills/social-media/xurl/SKILL.md` | MIT | xdevplatform + openclaw + OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/codebase-inspection/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `skills/software-development/dogfood/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/github/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/requesting-code-review/SKILL.md` | MIT | OCADE (adapted from obra/superpowers + MorAlekss) | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/simplify-code/SKILL.md` | MIT | OCADE (inspired by Claude Code /simplify) | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/spike/SKILL.md` | MIT | OCADE (adapted from gsd-build/get-shit-done) | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/systematic-debugging/SKILL.md` | MIT | OCADE (adapted from obra/superpowers) | inherited | Keep; third-party author; do not relicense |
| `skills/software-development/test-driven-development/SKILL.md` | MIT | OCADE (adapted from obra/superpowers) | inherited | Keep; third-party author; do not relicense |
| `skills/web/blocked-page-recovery/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/autonomous-ai-agents/agent-merge-conflict-arbiter/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/autonomous-ai-agents/antigravity-cli/SKILL.md` | MIT | Tony Simons (asimons81), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/autonomous-ai-agents/blackbox/SKILL.md` | MIT | OCADE (CARCC) | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/autonomous-ai-agents/dynamic-workflow/SKILL.md` | MIT | Teknium + OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/autonomous-ai-agents/grok/SKILL.md` | MIT | Matt Maximo (MattMaximo), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/autonomous-ai-agents/opencode/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/autonomous-ai-agents/openhands/SKILL.md` | MIT | Tim Koepsel (xzessmedia), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/blockchain/evm/SKILL.md` | MIT | Mibayy (@Mibayy), youssefea (@youssefea), ethernet8023 (@ethernet8023), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/blockchain/hyperliquid/SKILL.md` | MIT | Hugo Sequier (Hugo-SEQUIER), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/blockchain/solana/SKILL.md` | MIT | Deniz Alagoz (gizdusum), enhanced by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/communication/one-three-one-rule/SKILL.md` | MIT | Willard Moore | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/ai-presenter-video/SKILL.md` | MIT | cclank (), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/anatomy/SKILL.md` | MIT | Ryan (wheresryan22), ported to OCADE by CARCC | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/archify/SKILL.md` | MIT | tt-a1i | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/ascii-art/SKILL.md` | MIT | 0xbyt4, OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/auteur/SKILL.md` | MIT | agiwhitelist ( upstream agiwhitelist/auteur), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/baoyu-article-illustrator/SKILL.md` | MIT | 宝玉 (JimLiu) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/baoyu-comic/SKILL.md` | MIT | 宝玉 (JimLiu) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/brag/SKILL.md` | MIT | Shunit Haviv Hakimi (shunithaviv) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/brag-slim/SKILL.md` | MIT | Shunit Haviv Hakimi (shunithaviv) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/comfyui/SKILL.md` | MIT | [kshitijk4poor, alt-glitch, purzbeats] | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/concept-diagrams/SKILL.md` | MIT | v1k22 (original PR), ported into ocade | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/creative-ideation/SKILL.md` | MIT | SHL0MS | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/design-md/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/creative/draw-your-font/SKILL.md` | MIT | Danilo Znamerovszkij (), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/dream-loop/SKILL.md` | MIT | Anshu Chimala (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/excalidraw/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/creative/heartmula/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/hyperframes/SKILL.md` | Apache-2.0 | heygen-com | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/impeccable/SKILL.md` | Apache-2.0 | Paul Bakaus (pbakaus) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/ip-as-logo/SKILL.md` | MIT | s1dashu ( upstream s1dashu/ip-as-logo-skill), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/kanban-video-orchestrator/SKILL.md` | MIT | [SHL0MS, alt-glitch] | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/meme-generation/SKILL.md` | MIT | adanaleycio | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/mono-color/SKILL.md` | MIT | Yan Liu (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/pixel-art/SKILL.md` | MIT | dodo-reach | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/pretext/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/creative/simple-english/SKILL.md` | MIT | AminBlg (), ported by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/sketch/SKILL.md` | MIT | OCADE (adapted from gsd-build/get-shit-done) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/social-media-content-calendar/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/system-atlas/SKILL.md` | MIT | Harshyt Goel (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/tldraw-offline/SKILL.md` | MIT | Teknium + OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/creative/unreal-mcp/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/data-science/jupyter-notebook/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/devops/actual-setup/SKILL.md` | MIT | shl0ms + OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/devops/docker-management/SKILL.md` | MIT | sprmn24 | inherited | Keep; third-party author; do not relicense |
| `optional-skills/devops/inference-sh-cli/SKILL.md` | MIT | okaris | inherited | Keep; third-party author; do not relicense |
| `optional-skills/devops/ocade-s6-container-supervision/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/devops/pinggy-tunnel/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/devops/setup-wizard-generator/SKILL.md` | MIT | "Matt Pocock (mattpocock/skills, wizard) + OCADE" | inherited | Keep; third-party author; do not relicense |
| `optional-skills/devops/watchers/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/dogfood/adversarial-ux-test/SKILL.md` | MIT | Omni @ Comelse | inherited | Keep; third-party author; do not relicense |
| `optional-skills/email/agentmail/SKILL.md` | MIT | Haakam Aujla (Haakam21), AgentMail | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/3-statement-model/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/comps-analysis/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/dcf-model/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/excel-author/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/lbo-model/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/merger-model/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/polymarket/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/pptx-author/SKILL.md` | Apache-2.0 | Anthropic (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/finance/stocks/SKILL.md` | MIT | Mibay (Mibayy), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/gaming/minecraft-modpack-server/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/gaming/pokemon-player/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/health/fitness-nutrition/SKILL.md` | MIT | Hailey Marshall (haileymarshall), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/health/neuroskill-bci/SKILL.md` | MIT | OCADE + CARCC | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mcp/fastmcp/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/mcp/mcp-oauth-remote-gateway/SKILL.md` | MIT | Ben Barclay (benbarclay), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mcp/mcporter/SKILL.md` | MIT | community | unverified | Keep; provenance unverified, owner to confirm |
| `optional-skills/media/gif-search/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/media/songsee/SKILL.md` | MIT | community | unverified | Keep; provenance unverified, owner to confirm |
| `optional-skills/mlops/accelerate/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/chroma/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/evaluation/evaluating-llms-harness/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/faiss/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/flash-attention/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/inference/llama-cpp/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/inference/serving-llms-vllm/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/lambda-labs/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/modal/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/models/segment-anything-model/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/nemo-curator/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/obliteratus/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/mlops/peft/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/pytorch-fsdp/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/pytorch-lightning/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/research/dspy/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/saelens/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/simpo/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/slime/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/tensorrt-llm/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/torchtitan/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/training/axolotl/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/mlops/training/unsloth/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/payments/stripe-link-cli/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/payments/stripe-projects/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/box/SKILL.md` | MIT | Chris Kim (iskysun96), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/canvas/SKILL.md` | MIT | community | unverified | Keep; provenance unverified, owner to confirm |
| `optional-skills/productivity/decision-questionnaire/SKILL.md` | MIT | "Matt Pocock (mattpocock/skills, to-questionnaire) + OCADE" | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/here-now/SKILL.md` | MIT | here.now | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/live-dashboard/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/memento-flashcards/SKILL.md` | MIT | Memento AI | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/property-listings/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/shop/SKILL.md` | MIT | Joe Rinaldi Johnson (joerj123), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/siyuan/SKILL.md` | MIT | FEUAZUR | inherited | Keep; third-party author; do not relicense |
| `optional-skills/productivity/telephony/SKILL.md` | MIT | CARCC | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/research/bioinformatics/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/blogwatcher/SKILL.md` | MIT | JulienTant (fork of Hyaxia/blogwatcher) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/darwinian-evolver/SKILL.md` | MIT | Bihruze (Asahi0x), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/domain-intel/SKILL.md` | MIT | FurkanL0, OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/drug-discovery/SKILL.md` | MIT | bennytimz | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/gitnexus-explorer/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/llm-wiki/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/research/osint-investigation/SKILL.md` | MIT | OCADE (adapted from ShinMegamiBoson/OpenPlanter, MIT) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/parallel-cli/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/research/qmd/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/research-paper-writing/SKILL.md` | MIT | Orchestra Research | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/rss-feeds/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/research/scrapling/SKILL.md` | MIT | FEUAZUR | inherited | Keep; third-party author; do not relicense |
| `optional-skills/security/1password/SKILL.md` | MIT | arceus77-7, enhanced by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/security/godmode/SKILL.md` | MIT | OCADE + Teknium | inherited | Keep; third-party author; do not relicense |
| `optional-skills/security/oss-forensics/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/security/sherlock/SKILL.md` | MIT | unmodeled-tyler | inherited | Keep; third-party author; do not relicense |
| `optional-skills/security/unbroker/SKILL.md` | MIT | SHL0MS (github.com/SHL0MS) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/security/web-pentest/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/smart-home/openhue/SKILL.md` | MIT | community | unverified | Keep; provenance unverified, owner to confirm |
| `optional-skills/social-media/reddit-reading/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/software-development/ast-grep/SKILL.md` | MIT | Yeongyu Kim (code-yeongyu), adapted by OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/software-development/code-wiki/SKILL.md` | MIT | Teknium (teknium1), OCADE | inherited | Keep; third-party author; do not relicense |
| `optional-skills/software-development/grill-me/SKILL.md` | MIT | "Rafael Zendron (rafaumeu) + Matt Pocock (mattpocock/skills, grilling) + OCADE" | inherited | Keep; third-party author; do not relicense |
| `optional-skills/software-development/inspecting-ocade-desktop-dom/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/software-development/node-inspect-debugger/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/software-development/ocade-skill-authoring/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/software-development/pr-lens/SKILL.md` | MIT | Coldtea AI (adapted by CARCC) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/software-development/python-debugpy/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/software-development/rest-graphql-debug/SKILL.md` | MIT | eren-karakus0 | inherited | Keep; third-party author; do not relicense |
| `optional-skills/software-development/subagent-driven-development/SKILL.md` | MIT | OCADE (adapted from obra/superpowers) | inherited | Keep; third-party author; do not relicense |
| `optional-skills/web-development/cloudflare-temporary-deploy/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/web-development/har-derived-api-client/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/web-development/page-agent/SKILL.md` | MIT | OCADE | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/web-development/publish-site/SKILL.md` | MIT | OCADE (CARCC) | OCADE-owned | Replace `license:` value in replacement pass (not deleted) |
| `optional-skills/web-development/scrollcraft/SKILL.md` | MIT | 'nateherkai (upstream scroll-craft), ported by OCADE' | inherited | Keep; third-party author; do not relicense |

## 9. apps/companion

Added with the companion docs pass. Read-only scan of `apps/companion/` at base `7d244144`: `pyproject.toml`,
`build.py`, `companion/*.py`, `tests/*.py`, and the new `README.md`.

- **Licence files:** none in `apps/companion/` (no LICENSE, COPYING or NOTICE).
- **Headers:** none. No licence header, copyright line or SPDX identifier in any companion `.py` or `.toml` file.
- **Manifest:** `apps/companion/pyproject.toml` has no `license` field, the same as the other manifests in section 3.
- **Owner class of the companion code:** OCADE-owned. Action: add a `license` field to `pyproject.toml` when the new licence lands.

Components that ship in the companion executable, or are needed to build it. Full versions and sources are in
`docs/companion-dependency-licences.md`.

| Component | Ships in | Licence | Owner class | Action |
|---|---|---|---|---|
| pystray 0.19.5 | Tray build, all platforms | LGPL-3.0 (metadata `LGPLv3`) | inherited | Keep. `build.py` copies `COPYING` and `COPYING.LGPL` to `licenses/` and writes `SOURCE-OFFER.txt`. |
| python-xlib 0.33 | Linux tray build (pulled in by pystray) | LGPL (licence file is LGPL-2.1; metadata `LGPLv2+`) | inherited | Keep. `build.py` copies `LICENSE` to `licenses/`. |
| httpx, httpcore, h11, anyio, idna, keyring, jaraco.*, Pillow | Executable | BSD-3-Clause, MIT, MIT-CMU | inherited | Keep the upstream licence files in the bundle (**to verify** the bundle includes them). |
| certifi | Executable (TLS CA bundle) | MPL-2.0 (file-level copyleft) | inherited | Keep. **To verify** that the bundle carries its licence file. |
| SecretStorage, jeepney, cryptography, cffi, pycparser | Linux keyring backends, **to verify** | BSD-3-Clause, MIT, Apache-2.0 OR BSD-3-Clause, MIT | inherited | Confirm after a build which of these are bundled. |
| pyinstaller 6.22.3 | Build tool only | GPL-2.0-or-later with the bootloader exception | inherited | Not a library in the executable. The bootloader exception covers the embedded bootloader. |

**Gap for the owner.** The onefile executable statically contains the LGPL code of pystray and python-xlib.
The notices and source offer make the source obtainable, but the LGPL also expects the user to be able to
replace the LGPL library. The owner should decide whether a single frozen executable meets that requirement, or
whether the tray build should ship the LGPL libraries as separate files. This is a legal question, not a
technical one, and this pass records it without deciding it.
