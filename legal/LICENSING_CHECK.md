# Licensing consistency check

Base: 781765a7 (branch worktree-agent-a64bdfee50e2a6f07). Checked 2026-12-13.
Scope: LICENSE, PROPRIETARY_SCOPE.md, README.md license section, legal/, pyproject.toml
license fields, NOTICE and LICENSE files, and copyright strings in the desktop and installer apps.

## Result summary

- MIT notice text is intact and unedited.
- Every citation of the MIT notice resolves to an existing file. No `LICENSE.MIT` reference remains in the tree.
- Copyright strings for CARCC and OCADE are consistent across the app, installer and website. The Nous Research year differs (see owner questions).
- One naming fix was made, in `plugins/security-guidance/NOTICE`.
- No notice was deleted and no legal wording was changed.

## 1. MIT notice integrity

- `legal/upstream/NOUS-RESEARCH-MIT.txt` is the standard MIT text, "Copyright (c) 2025 Nous Research".
- Commit 70e8d23b renamed `legal/upstream/LICENSE.MIT` to this path at 100% similarity. No content change.
- sha256: `821556e6336796450ab852d375117b48a4887e71d255794fd6318d99982a5ab6`. Not edited in this change.

## 2. Links to the MIT notice

| Citing file | Target | Status |
|---|---|---|
| `LICENSE:21` | `legal/upstream/NOUS-RESEARCH-MIT.txt` | exists |
| `PROPRIETARY_SCOPE.md:20` | same | exists |
| `README.md:413` | same, plus `LICENSE` and `PROPRIETARY_SCOPE.md` | exists |
| `pyproject.toml:35` `license-files` | `LICENSE`, `legal/upstream/NOUS-RESEARCH-MIT.txt`, `PROPRIETARY_SCOPE.md` | all exist |
| `skills/creative/p5js/UPSTREAM_PROVENANCE.md:5` | `../../../legal/upstream/NOUS-RESEARCH-MIT.txt` | exists (resolved from the file's directory) |

- `git grep LICENSE.MIT` finds only `INTEGRATION_PLAN.md`, which is a historical planning note.
- The PROPRIETARY_SCOPE.md targets all exist: `assets/ocade-mark-black.svg`, `assets/ocade-mark-white.svg`, `ocade_platform/private_files.py`, `tests/ocade_platform/test_private_files.py`, `ui-tui/scripts/private_image.py`, `apps/desktop/electron/private-files.ts`, `apps/desktop/electron/private-credential-files.test.ts`.

## 3. Copyright lines

| Location | Line |
|---|---|
| `LICENSE:3` | `Copyright © 2026 CARCC. All Rights Reserved.` |
| `apps/bootstrap-installer/src-tauri/tauri.conf.json:40` (publisher `CARCC`) | `OCADE by CARCC. Includes upstream software: Copyright © 2026 Nous Research.` |
| `apps/desktop/electron/main.ts:1412` (`ABOUT_COPYRIGHT`) | same as above |
| `apps/desktop/scripts/set-exe-identity.mjs:92` (`LegalCopyright`, `CompanyName: 'CARCC'`) | same, with `(c)` in place of `©` |
| `website/docusaurus.config.ts:467` | `Copyright © 2026 CARCC. All Rights Reserved. ...` |

- Naming is consistent: CARCC is the owner and publisher, OCADE is the product, and the upstream credit is the same in all three app strings.
- `apps/desktop` has no `src-tauri` directory. The Tauri config lives under `apps/bootstrap-installer`.
- `apps/desktop/electron-builder.config.cjs` and `apps/desktop/package.json` have no copyright field. Their only related key is `legalTrademarks` (display name).
- The only difference is `©` versus `(c)` in the Windows version resource. This is likely intentional ASCII, so it was left alone.

## Changes made

- `plugins/security-guidance/NOTICE`
  - Line 1: `Ocade Agent` becomes `OCADE Agent`. The underline is unchanged in length.
  - Line 26: `The Ocade-side` becomes `The OCADE-side`.
  - Line 27: `by Carcc` becomes `by CARCC`.

`REBRAND_CHANGES.md` lists `LICENSE`, `legal/`, `PROPRIETARY_SCOPE.md` and the MIT copyright line as "not to be touched". It does not mention plugin NOTICE prose. The `Ocade` spelling is used on purpose in code prose, so the line 1 and 26 changes are the most debatable edits. Revert them if the owner wants NOTICE text frozen. The `CARCC` fix is clearly naming. No test or script reads this NOTICE file.

No other edits were made. The broken p5js link noted in INTEGRATION_PLAN.md was already fixed at base 781765a7.

## Owner questions (legal wording, not changed)

1. **Nous Research copyright year.** The upstream MIT notice says 2025. The app strings (tauri.conf, main.ts, set-exe-identity), the bundled `skills/productivity/pdf/LICENSE`, `skills/productivity/microsoft-office/LICENSE` and `apps/desktop/src/plugins/ocade-bots/LICENSE` say 2026. Should the credit match the upstream year?
2. **MIT claims in docs versus the proprietary LICENSE.** These say OCADE is MIT or that contributions are MIT:
   - `website/docs/reference/faq.md:96` says OCADE is "free and open-source (MIT license)".
   - `website/docs/getting-started/official-domains.md:61` says "OCADE is MIT-licensed".
   - `CONTRIBUTING.md:1093` says contributions are "licensed under the [MIT License](LICENSE)". The link text says MIT but the target is the proprietary LICENSE.
   - `website/docs/developer-guide/contributing.md:481` says the same as CONTRIBUTING.md.

   - `plugins/security-guidance/NOTICE` lines 26-28 say the OCADE-side glue code is "licensed under the MIT License that applies to the rest of the ocade-agent project". This implies the whole project is MIT.

   These conflict with `LICENSE` and `PROPRIETARY_SCOPE.md`, which make original OCADE/CARCC material proprietary. Owner to decide the contribution terms and correct the wording. The NOTICE wording was not changed.
3. **Owner of the original work.** `LICENSE` §1 says the material is "exclusively owned by HAANS ANTONI" and that CARCC is only the "owning organization identity". The copyright lines name CARCC as the copyright holder. The draft in `legal/CARCC-OCADE-License-Draft.md` says CARCC "owns or has authority to license". Confirm who the rights holder is.
4. **Status of the draft.** `legal/CARCC-OCADE-License-Draft.md` is titled "Draft for CARCC adoption". Its title differs from `LICENSE` ("OCADE PROPRIETARY LICENSE"). Confirm whether the draft will replace `LICENSE`, and whether `pyproject.toml`'s `LicenseRef-OCADE-Proprietary AND MIT` changes with it.
5. **Project identifier.** `plugins/security-guidance/NOTICE` line 28 says "the ocade-agent project". This was left as is in case it is an intentional project or package identifier. Confirm whether it should read OCADE.
6. **Mixed `©` and `(c)`.** The Windows version resource in `set-exe-identity.mjs` uses `(c)`. Confirm if this is intentional ASCII.
