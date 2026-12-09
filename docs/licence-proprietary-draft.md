# DRAFT: OCADE proprietary licence notice

**DRAFT FOR OWNER REVIEW. NOT IN FORCE. NOT APPLIED.** This text does not replace the root `LICENSE` in this pass. It is written last, after all coding, and only after the owner approves it. The companion inventory is `docs/licence-inventory.md`.

---

OCADE PROPRIETARY NOTICE

Copyright (c) 2026 [OWNER LEGAL NAME, TO CONFIRM] / CARCC. All rights reserved.

1. **Scope.** This notice applies only to original OCADE material that the rights holder exclusively owns and that is identified in `PROPRIETARY_SCOPE.md` [scope list to be re-verified before adoption]. It does not apply to any inherited or third-party component listed in section 4.

2. **Reservation of rights.** All rights are reserved. No licence is granted to copy, modify, merge, publish, distribute, sublicense, sell, or make derivative works of the proprietary material, except as granted in a written agreement signed by the rights holder. Possession, access, cloning, or availability of the repository grants no permission.

3. **Statutory rights.** Nothing in this notice removes rights that cannot lawfully be excluded.

4. **Inherited and third-party components.** The components below keep their own licences. This notice does not relicense, restrict, or revoke them.

   - Core MIT licence (Nous Research, 2025): `legal/upstream/LICENSE.MIT`. This is the only file currently in `legal/upstream/`.
   - `plugins/security-guidance/`: Apache License 2.0. See `plugins/security-guidance/LICENSE` and `plugins/security-guidance/NOTICE`.
   - `plugins/ocade-achievements/`: MIT. See `plugins/ocade-achievements/LICENSE`.
   - `scripts/whatsapp-bridge/`: MIT, adapted from Baileys. See `scripts/whatsapp-bridge/PASSKEY-LICENSE`.
   - `apps/desktop/src/plugins/ocade-bots/`: MIT. See `apps/desktop/src/plugins/ocade-bots/LICENSE`.
   - `apps/desktop/src/fonts/`: SIL Open Font License 1.1. See `MonaSans-OFL.txt` and `Oswald-OFL.txt` in that folder.
   - `optional-skills/research/research-paper-writing/templates/`: LaTeX Project Public License.
   - `skills/` and `optional-skills/`: each bundled skill keeps the licence and author named in its own `LICENSE` file or `SKILL.md` frontmatter. See `docs/licence-inventory.md`, sections 1 and 8.
   - `tests/agent/` pool test files: header names Nous Research under Apache 2.0. Pending owner resolution against the MIT text above.
   - `ui-tui/packages/ocade-ink`: suspected derivative of Ink and Yoga (MIT). Attribution pending.

   Note: `legal/upstream/` holds only the core MIT licence. Texts for the other components are at the in-tree paths above, not in `legal/upstream/`.

5. **Disclaimer.** To the extent permitted by law, the proprietary material is supplied AS IS, without warranties of merchantability, fitness for a particular purpose, or non-infringement.

6. **Limitation.** To the extent permitted by law, the rights holder is not liable for losses arising from use of the proprietary material.

7. **Governing law and contact.** [OWNER TO SPECIFY]

---

**Owner review notes (delete before adoption)**

- Confirm the legal name of the rights holder. The current root `LICENSE` names "CARCC" and refers to HAANS ANTONI via `PROPRIETARY_SCOPE.md`.
- Re-verify the `PROPRIETARY_SCOPE.md` list. It designates the `assets/ocade-mark-*.svg` brand marks as proprietary.
- Decide whether the new text replaces or amends the current root `LICENSE`, which already states a scoped proprietary notice.
- Update `CONTRIBUTING.md`, `CONTRIBUTING.es.md`, and `website/docs/developer-guide/contributing.md`. They say contributions are MIT under `LICENSE`.
- Update `package.json` and `pyproject.toml` licence fields, and the `license-files` entry.
- Keep `tests/docker/test_license_file_present.py` and `tests/e2e/core/upgrade/test_upgrade_path.py` passing. Both expect `LICENSE` to exist.
- Replace the `license:` values in the 33 OCADE-owned SKILL.md files listed in `docs/licence-inventory.md`, section 8. Confirm their provenance first, because author lines are not proof of origin.
