# OCADE production readiness

Date: 2026-12-05. **Not approved for customer launch. Verification is in progress.**

## GitHub setup

Created public `CARCC-OCADE/OCADE-AGI`; authenticated CARCC-OCADE has ADMIN access.
Origin targets that repository and the default branch is main. Reviewed source was pushed and remote main independently verified at
`752e649f6f8e7a18247648f91e5fed77dae596fd`. Cloud Actions are running and have exposed additional failures.
Final verified release SHA is not established.
Initial published baseline: `752e649f6f8e7a18247648f91e5fed77dae596fd`; subsequent remediation is in progress.
The import baseline is a truthful new history, not recovered upstream authorship history.
Provider secret scanning and push protection are enabled, as are Dependabot alerts and
security updates. Non-provider scanning and validity checks remain disabled in GitHub's
response despite an enable request; no successful enablement is claimed.

## Backup and source inventory

The recoverable pre-change archive contains 29,231 files and passed CRC verification.
The tracked distribution snapshot before the latest edits contained 25,838 files,
281,602,042 bytes and 5,622,029 physical text lines. It excludes dependencies and caches;
these are snapshot counts, not current post-change totals. Private audit data, personal
contributor records and raw scanner outputs remain outside public distribution.

## Dependency security

Initial workspace scan: 31 advisory records (one critical, 24 high, six moderate).
Patched workspace pnpm audit: zero advisories. [SUPERSEDED 2026-12-12: the zero-advisory result above
is kept as history and is no longer current. A live `pnpm audit --json` run on 2026-12-12 (02:32 UTC),
against the workspace `pnpm-lock.yaml` with no `node_modules`, exited 1 and reported one moderate
advisory: id 1251594, npm `glob` <=14.0.5, installed as glob 7.2.3 at
`apps__desktop>app-builder-lib>electron-builder-squirrel-windows>electron-winstaller>@electron/asar>glob`.
Evidence: that command's output, not stored in this repository.] Exact security exceptions preserve the
normal release-age quarantine for unrelated packages. The Python project was relocked
through project PM tooling; comparison showed semver 3.1.0 to 3.2.0 and restoration of the
verified original speech-dependency repository at the unchanged pinned commit.
A fresh isolated test environment was built from that lock.

All 1,771 unique package/version queries from the Python and three standalone npm locks
returned zero OSV matches and zero query errors after remediation. This is a scoped
snapshot result, not proof against unknown flaws or external plugin environments.
The missing Rust application lock was generated and its compiler pinned to Rust 1.100.1.
Its initial 530 registry versions returned four maintenance advisories: chrono (RUSTSEC-2026-0543),
zbus_names (RUSTSEC-2026-0371), zvariant (RUSTSEC-2026-0370), and zvariant_derive
(RUSTSEC-2026-0372). These are unmaintained-package notices affecting all versions, with
no patched-version escape. No advisory ignore was added. Removing the unused opener plugin eliminated the latter three; the regenerated lock contains 500 registry versions and one chrono maintenance match.

## Rust dependency migration

chrono arrives through serde_with and tauri-utils. The other three arrive through
zbus 5 in tauri-plugin-opener. The maintained replacements identified by RustSec are
jiff/time and the merged zbus 6 modules. OCADE cannot switch transitive crate APIs by
forcing incompatible versions. Both all-target normal/build and all-feature dependency trees show chrono is inactive. This is not a clean-lock claim. Required work: verify target builds and the scanner disposition;
upgrade or independently port the owning Tauri integrations; test native opener, date
serialization, signing and updater behavior; regenerate the lock and rescan. Vendoring
or porting inherited code must retain its license and attribution. Removing functionality
or hiding the advisories is not an accepted migration.

## Secret and personal-data review

Checksum-verified Gitleaks 8.30.1 scanned approximately 251 MB of the three-commit history.
After explicit review, it returned zero unreviewed findings. The original 1,012 findings
included 621 public image-download UUID occurrences and 391 fixtures, source identifiers,
public integration IDs and examples. All 130 otherwise unresolved unique candidate
values received source-context review. Exact historical exceptions comprise 413 unique
fingerprints; default rules remain enabled and future commits/changed values are rescanned.
See SECRET_SCAN_REVIEW.md. Two detected PEM fixtures fail private-key parsing; the JWT
fixture contains only the public example subject. No live authentication proof is claimed
for synthetic fixtures. The actual staged changes and final history still require rescanning.

Live DocSearch key ACL verification found only search/listIndexes/settings/browse, no
write/admin access. The accidentally renamed index returned 404; restoring the actual
external provider ID returned HTTP 200 and 227 hits for the verification query. This is
an inherited public index, not a CARCC-owned service. Owned replacement remains pending.

## Python and Windows checks

Independent backend migration reproduction initially found 13 failures. Fixed host-scoped
account lookup, native command expectations, native mode preservation, protected Windows
credential-file creation and sanitizer failure handling. Focused run: 238 passed, 21 foreign
platform skips. Activation: nine passed. Writer siblings: nine passed, one foreign-platform
skip. Regression failures were reproduced before fixes where recorded in the receipts.
Windows fixes were committed with hooks enabled. Snapshot checking subsequently exposed
CRLF conversion of generated Git attributes; that fix is committed and independent
snapshot shim/line-ending checks now pass.

Full Python discovery found 8,929 files and an estimated 65,873 tests. That run was interrupted
under memory pressure after a completed file passed 106 tests with five platform skips.
It is not a full-suite pass. All required native OS and release suites remain pending.

## JavaScript and interface checks

Serial root suite: 49 files passed; 280 tests passed, 34 existing skips; 228.76 seconds process
elapsed. This supersedes earlier overloaded timeout runs without weakening their assertions.
Expanded desktop native run: 4,404 passed, 60 failed, 240 skipped across 477 files.
Web baseline: 634 passed, two failed. TUI baseline: 2,060 passed, 11 failed, six skipped.
Desktop UI reached its 3,600-second process deadline and remains incomplete.
Individual failures are recorded in PRODUCTION_CHECKLIST.json.

Focused fixes: 23 web tests passed after correcting branding/base-path fixtures; 39 TUI
storage/branding/locale/terminal-configuration tests passed; 13 native resume tests passed;
four actual image-staging tests passed. Windows image privacy was independently checked
against native ACLs, exposing and then proving the private-file fix. Failed journal writes
now use a real portable filesystem obstruction in tests, preserving durable retry proof.
No failing test was disabled and no execution-policy bypass was added.
Full current TUI rerun: 269 files, 2,071 passed, six existing skips in 247.11 seconds. TUI types and 17 packaging tests passed. Locale snapshots were regenerated; desktop identity passed in isolation under unchanged deadlines. Other desktop failures remain.
Full affected suites, lint and types must be rerun after the latest edits.

## Builds and CI configuration

TypeScript checks and web production build passed with the patched workspace lock before
later implementation edits. Desktop production build completed successfully in 584.78
seconds; its dirty-source warning prevents release acceptance. Build output is not a signed,
verified customer artifact. The source-check command passed all 23 checks before subsequent
changes; its later snapshot run found the corrected attribute issue and an overloaded
120-second Git inventory timeout. Full current checks remain required.

Core CI's 16-workflow closure was inspected and 15 workflows moved to standard GitHub
runners and independently verified official checkout. Windows worker counts match standard
runner capacity. Desktop E2E was enabled and its skipped-release exemption removed: three
new regressions failed before the fix; 148 gate/timings tests then passed, including native Windows/macOS frontend applicability and failure propagation. The required aggregate
check name was bumped to v3. Blocking OSV scanning covers six authoritative locks; weekly
dependency updates, full-history Gitleaks and Python/TypeScript CodeQL are configured.
Remote runs, branch rules and specialized publishing infrastructure remain unverified.
Actionlint 1.7.12 does not recognize GitHub's documented cache-mode property; valid cache
isolation settings were retained rather than removed to appease an outdated validator.

## Live functionality, OS and performance

The pinned computer driver reports healthy Windows UI Automation, an interactive session
and visible windows. The actual application-list handler returned results in 99.14 seconds,
with incomplete UWP enumeration reported. This proves basic availability, not acceptable
latency or complete computer-control coverage. No mocked run is counted as live control.
Excel, Word, PowerPoint, Blender and CAD UI workflows remain unverified on this host.
Real model-driven single/multi-agent tasks, browser automation, customer buttons/settings,
provider OAuth and recovery/load scenarios have not all passed live acceptance.

Rust installation succeeded in an isolated tool store. Native cargo test --locked --lib
reproduced missing MSVC linker link.exe; native C++ Build Tools or cloud Windows verification
is required. macOS and Linux hardware tests have not run. Memory pressure on this 16 GB
host forced serial timing-sensitive runs. No validated throughput, p95 latency, memory
ceiling, concurrency target or soak benchmark exists. Installation/signing, credentials,
OAuth registrations and owned deployment infrastructure remain explicit gates.

## Branding, documentation and licensing

Repaired 475 obsolete project repository destinations across 247 files, with per-file backups.
Restored 100 invalid provider-domain references across 42 files to the verified provider's
actual domain. Removed the expired promotional guide and its sidebar entry. README now
states verification status and uses source setup instead of unverified hosted installer URLs.
The legacy-term inventory found 13,491 matched lines across 3,443 files; many are required
external providers/models/catalog locations and test data. No zero-unintended-reference
claim is made until review and final rescan finish. The external DocSearch index name is
an explicit operational exception until a CARCC-owned index is provisioned.

Primary proprietary LICENSE covers only exclusively owned original material. Inherited core
MIT terms and mandatory third-party/font notices remain in force. New private-file helpers
are explicitly scoped in PROPRIETARY_SCOPE.md; inherited calling files are not falsely
relicensed. No legally redundant mandatory license notice was identified for deletion.

## Acceptance calculation

PROGRESS.md tracks 12 equally weighted acceptance groups. Only recoverable backup/local
Git baseline is fully complete: 1/12 = 8.3%. Partial work is not counted as a complete group.
This is a conservative verification percentage, not a subjective capability score.
Launch requires complete source/privacy review, remaining advisories and implementation
failures, all native/cloud tests, live supported workflows, measured reliability targets,
clean committed source, verified remote checks and reproducible signed release artifacts.
No unavailable, failed, interrupted or skipped gate counts as passed.

## First cloud verification update

Run 47398390527 found executable modes lost at the Windows import. Recovered 468 actual
shebang entry points as executable, verified independently in the index. Installer generation
drift was reproduced and corrected from its authority, including restoration of the verified
external artifact mirror. Nine focused installer/mirror tests passed with two foreign-platform
skips. Remote complete-history secret scanning passed. [UNVERIFIED as of 2026-12-12: the
"zero open vulnerability alerts" statement was recorded on 2026-12-05 in this cloud verification
update (run 47398390527 and its Dependabot reading). This session had no authenticated Dependabot
query: the proxy-injected environment token was not used, so nothing here re-checks it, and it
must not be cited as current.] Blocking OSV still reports the inactive locked chrono maintenance notice. Cloud tests
are not green and the published baseline is not approved for launch.

Additional desktop focused verification passed 120 tests across five files. The SDK fixture
now collects correctly and reaches a missing local Windows SDK; no SDK pass is claimed.
Acceptance now has 2/12 completed equal groups (16.7%): backup/local Git and reviewed public
source publication. Current full tests, release builds and live feature coverage remain open.

## Subsequent independently verified corrections

Native desktop credential writes now create protected Windows ACLs before receiving bytes.
Native regressions failed first; 54 sibling tests and the scoped Electron typecheck passed.
Full local desktop typecheck timed out and remains unverified. Dashboard path traversal
regressions failed first; five focused tests pass after validation and own-property lookup.

The initial JavaScript CodeQL scan returned 200 findings, including 117 high and 83 medium
scanner severities. Two Map dispatch findings were proved false positives and documented
in GitHub; remaining findings require individual triage. Python analysis remains pending.
A successful analysis job is not a vulnerability-free result.

Three runtime scratch modules were mistakenly excluded from publication. They are restored
with their inherited licensing unchanged. Focused source/catalog verification passed 38
tests with 26 existing platform skips. Clean-cloud source verification is still required.
Previously credited publication completeness is withdrawn: current acceptance is 1/12
complete groups (8.3%) until corrected distribution is independently verified.

Generated skill docs were refreshed. Icon structural checks pass locally, but Linux and
Windows output bytes differ; cause and pixel equivalence remain unverified. Diagnostic
artifacts preserve the strict failing gate. Full web verification timed out; the isolated
SessionsPage file passes all five tests unchanged. Customer launch remains blocked.
