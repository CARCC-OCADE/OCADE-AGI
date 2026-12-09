# OCADE proprietary scope

The primary LICENSE applies to exclusively owned original OCADE/CARCC work of
HAANS ANTONI. It does not relicense the inherited implementation.

The original OCADE geometric mark source files `assets/ocade-mark-black.svg` and
`assets/ocade-mark-white.svg` are designated proprietary branding material at the
owner's instruction. Copies of those marks embedded in generated artwork retain
that scope; inherited platform composition and icon-generation code do not.

The newly authored `ocade_platform/private_files.py` and
`tests/ocade_platform/test_private_files.py`, and the new bridge
`ui-tui/scripts/private_image.py`, created during the 2026-12-04 remediation,
are designated original OCADE work under the primary LICENSE at the owner's instruction.
This designation does not extend to the inherited files that call them, their upstream
implementation, the operating-system APIs, or the third-party libraries they use.

All inherited source, third-party packages, contributor work, required notices,
and material with unverified ownership are excluded. Inherited core code retains
the MIT terms in `legal/upstream/NOUS-RESEARCH-MIT.txt`; separately licensed components
retain their own notices. Future proprietary code must be explicitly identified
with ownership/provenance before being added to this scope. This notice does not
certify exclusive ownership of any additional existing code.

- `apps/desktop/electron/private-files.ts`: original protected native file creation helper.
- `apps/desktop/electron/private-credential-files.test.ts`: original native credential privacy regressions.
