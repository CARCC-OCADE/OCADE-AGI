# Integration plan: conflict map, merge order, risk

Scope: map conflicts only. No merge, no push, no PR, no ref moved. Base is `origin/main` (9f6242b8).
Method: `git fetch --all --prune`; `git log origin/main..<b>`; `git diff --name-only origin/main...<b>`;
`git merge-tree --write-tree` for each branch against `origin/main`, pairwise, and as a 3-way dry run.
The dry run used `git commit-tree` to create dangling objects only. No ref was written.

## 1. Branch inventory

| Branch | Head | Commits ahead of main | Files changed | Clean vs main | Clean pairwise |
|---|---|---|---|---|---|
| origin/claude/great-bohr-9m39w0 | fbd3c2b0 | 101 | 1006 (+21085 / -2977) | yes | yes |
| origin/fix/production-verification | 0d92d2db | 87 | 994 (+20438 / -2964) | yes | yes |
| origin/fix/ocade-branding-and-license-path | 0815942e | 2 | 8 (+9 / -8) | yes | yes |
| origin/codex/ocade-carcc-documents | 19edf25e | 1 | 2 (+127, new files) | yes | yes |

Merge base for all four is `origin/main` (9f6242b8). `origin/main` has not moved past it.

## 2. Key structural finding: production-verification is a subset of great-bohr

- `git cherry origin/claude/great-bohr-9m39w0 origin/fix/production-verification` shows 0 commits unique to production-verification (patch-id match).
- `git cherry` the other way shows 13 commits unique to great-bohr, including `b8feda99` (companion pairing link fix, adds `apps/desktop/electron/companion/connect-link.ts`). production-verification does not have that file.
- Tree diff production-verification to great-bohr: 22 files. All 994 files touched by production-verification are also touched by great-bohr.
- Dry run: `merge(great-bohr, branding, codex, production-verification)` yields tree `e9cd58e5` both with and without production-verification. Merging production-verification adds nothing.

Decision: treat great-bohr as the base. Do not merge production-verification. Its review findings (REVIEW_FINDINGS.md) apply to the identical code in great-bohr. The supabase, files.py and intelligence paths are byte-identical between the two heads.

## 3. Conflict map (files touched by more than one branch)

Membership key: P = production-verification, G = great-bohr, B = branding, C = codex.

| Membership | File | Result |
|---|---|---|
| P G | 992 files (all of P's file set except the 2 below) | Identical content; no conflict. Merging P is a no-op. |
| P G B | `apps/desktop/electron/main.ts` | Clean. B adds `ABOUT_COPYRIGHT` const after `APP_NAME` and changes two `copyright:` lines. G moves one import (`isOcadeProcess`) and does not touch those lines. |
| P G B | `pyproject.toml` | Clean. B changes `license-files` (line 35). G adds a `filelock==4.3.0` override (~line 1343). Hunks do not overlap. |
| B only | `LICENSE`, `PROPRIETARY_SCOPE.md`, `README.md`, `apps/bootstrap-installer/src-tauri/tauri.conf.json`, `apps/desktop/scripts/set-exe-identity.mjs`, rename `legal/upstream/LICENSE.MIT` to `legal/upstream/NOUS-RESEARCH-MIT.txt` | No overlap. B also has a mode-only commit (0815942e) that keeps 100755. |
| C only | `OCADE-CARCC-Product-Review.pdf`, `legal/CARCC-OCADE-License-Draft.md` | New files. No overlap. |

Semantic (non-textual) conflicts:

1. **Stale link after the rename (B).** `skills/creative/p5js/UPSTREAM_PROVENANCE.md:5` still links `../../../legal/upstream/LICENSE.MIT`. B renames that file and fixes LICENSE, PROPRIETARY_SCOPE, README and pyproject, but not this file. Grep of the merged tree `e9cd58e5` finds it as the only remaining reference. Owner: whoever owns `skills/creative/p5js` or the branding branch. Not edited here.
2. **Legal wording (B, C).** B changes the copyright and licence text in LICENSE and tauri.conf. C adds a licence draft. Needs one legal owner to confirm the two agree. Not checked for content.
3. **Unlisted branches that conflict with great-bohr** (see section 5): `origin/claude/nifty-meitner-6te08f` (26 conflicted files, including `supabase/functions/ocade-intelligence/edge-handler.ts`, `ocade-intelligence/index.ts`, `ocade-provider-keys/handler.ts`, and `pnpm-lock.yaml`); `origin/claude/admiring-mccarthy-sep7hm` (143); `origin/claude/cool-carson-2yhcaz` (144).

Worktree branches: `git worktree list` shows 21 `worktree-agent-*` branches plus `claude/blissful-ritchie-28ojgc` (main checkout). All point at 9f6242b8, with 0 commits ahead of main. No conflicts exist yet. Re-run this plan when they commit.

## 4. Supabase migration history is forked (blocker)

- production-verification and great-bohr each have 10 migration files, dated 2026-12-06/07.
- `origin/claude/cool-carson-2yhcaz` and `origin/claude/admiring-mccarthy-sep7hm` contain snapshot commit `9c21cd24` with 140 migrations (dated 2026-08). Those include `claim_generation_transport`, `commercial_generation_permits` and payment/webhook migrations.
- production-verification's edge functions and `supabase/tests/approved_usage_policy.sql` call `ocade_claim_generation_transport`, `ocade_finalize_generation_permit` and `ocade_account_unlimited`. None of those three is defined by any migration on production-verification or great-bohr. See REVIEW_FINDINGS.md F1.
- `origin/claude/nifty-meitner-6te08f` deletes all 10 migration files and the supabase tests (1612 lines removed on that branch), and adds fixes B02, B03 and B06.

Decision: do not merge any supabase/ change until one migration series is chosen as canonical and the others are reconciled. Options and owner decision needed (not decided here): (a) snapshot `9c21cd24` as base; (b) the 10-file series plus the missing RPCs; (c) nifty-meitner's deletion, if production already applied them out of band. Each option changes what is deployed.

## 5. Unlisted remote branches (observed, not in the task list)

| Branch | Commits ahead of main | Merge vs great-bohr | Note |
|---|---|---|---|
| origin/claude/nifty-meitner-6te08f | 12 (last 2026-12-12) | 26 conflicts | Carries fixes for provider-key rate limit, permit finalize status, and 503-with-CORS on claim throw. Does not fix the pre-auth body read. Deletes supabase migrations. Newest supabase work. |
| origin/claude/admiring-mccarthy-sep7hm | 169 | 143 conflicts | Holds snapshot `9c21cd24` lineage. |
| origin/claude/cool-carson-2yhcaz | 190 | 144 conflicts | Holds snapshot `9c21cd24` lineage; also `desktop-bundled-release.yml`, `.gitignore`, `PROGRESS.md`. |
| origin/claude/eager-pascal-gb4nd7, eloquent-rubin-11ersh, great-cori-x2ynz2 | 87 / 93 / 93 | clean | Not pairwise-checked against branding or codex. |
| origin/CARCC-OCADE-patch-1, patch-2, claude/modest-faraday-7oaojj | 1 each | clean | Not pairwise-checked. |

## 6. Merge order (recommended)

1. **Base: `origin/claude/great-bohr-9m39w0`.** It supersedes production-verification and carries the companion fix. Rebase or fast-forward onto `origin/main`; 0 commits are behind main.
2. **`origin/fix/ocade-branding-and-license-path`.** Clean. Fix the p5js `LICENSE.MIT` link in the same change (conflict 1 above). The legal wording needs sign-off first.
3. **`origin/codex/ocade-carcc-documents`.** Clean, new files only. Needs legal review of the licence draft before it is merged into the same tree as branding.
4. **Skip `origin/fix/production-verification`.** Tree-identical result (verified). Keep as reference.
5. **Supabase: hold.** Resolve section 4 first. Then decide whether nifty-meitner's B02/B03/B06 fixes are rebased onto the chosen series.
6. Worktree branches as they commit: re-run section 3 for each.

## 7. Risk per branch

| Branch | Risk | Reason |
|---|---|---|
| great-bohr | High | 1006 files, 101 commits. Includes the supabase migration gap (F1), a pre-auth body read (F2), and CI/workflow changes whose green status is not verified here. |
| production-verification | Low to merge; High to ship as-is | Redundant for merge. Its review findings are live on great-bohr. |
| fix/ocade-branding-and-license-path | Low to medium | Clean textual merge. Stale link (conflict 1). Legal text change. |
| codex/ocade-carcc-documents | Low | Clean. Binary PDF. Legal content not reviewed. |
| Supabase lineage (cool-carson, admiring-mccarthy, nifty-meitner) | High | Three incompatible migration histories. Do not merge without an owner decision. |

## 8. Not verified

- Whether production Supabase already has the three missing RPCs applied out of band.
- Content of the legal documents (LICENSE, codex draft) beyond the conflict map.
- CI results on any branch. Only merge-tree and local reads were done.
- Pairwise merges of the unlisted clean branches with branding and codex.
