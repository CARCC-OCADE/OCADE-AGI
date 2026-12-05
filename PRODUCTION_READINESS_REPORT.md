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
Patched workspace pnpm audit: zero advisories. Exact security exceptions preserve the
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
skips. Remote complete-history secret scanning passed. Dependabot has zero open vulnerability
alerts; blocking OSV still reports the inactive locked chrono maintenance notice. Cloud tests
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

## Independent cloud verification and active repairs — 2026-12-05

- Main `9f6242b8a939002dfa8fce7856db3f0f710a5048`, CI run `47407253409`: required aggregate failed. Full native and Python results exposed additional failures; each extracted failure is recorded in PRODUCTION_CHECKLIST.json. Cancelled lanes and release-only skipped lanes are not passes.
- Actual SSH/Docker integration: 38 passed, zero failed/skipped. Fresh small-graph installation, PowerShell installer protocol, Python lint and Linux Rust tests passed. Corrected clean distribution therefore restores publication acceptance credit: 2/12 groups, 16.7%; ten groups remain incomplete.
- Native Windows TUI: 2,072 passed, four existing skips. macOS TUI: 2,045 passed, three failed, 28 existing skips. Windows and macOS desktop suites still fail; these are not supported-platform acceptance passes.
- Icon drift was compression-only: 94 PNG/ICO/ICNS files from Linux artifact versus Windows, zero content mismatches. Generator now retains equivalent encoding while rejecting changed pixels, metadata and invalid containers. Seventeen icon tests passed without relaxing the repository guard.
- Generated skill paths used Windows backslashes and the wrong repository. Native regression failed before; all six generator tests passed after. Regenerated 185 pages and catalogs from the corrected owner.
- Media buffering regressions failed before the fix; 179 route/sibling tests passed after, with five pre-existing skips. Additional redirect/deadline verification: five passed, including rejection before private-host contact and closure of a stalled stream.
- Full Python static import scan: 13,358 files, zero parse/read errors. Its two apparent missing modules were independently traced to the exported `pm.Store` class, not missing distribution files. Dynamic imports, resources and optional dependencies still need runtime verification.
- Combined CodeQL/OSV inventory contained 1,824 open scanner candidates (eight critical, 1,525 high, 290 medium, one informational), before two evidence-based native-Map false-positive dismissals were reconciled. These are not all confirmed exploitable vulnerabilities, and unresolved triage blocks security acceptance. Raw scanner data stays private. No blanket suppressions were added.
- Private GitHub vulnerability reporting is enabled and verified. Security contact documentation now points at that owned reporting channel. Proprietary ownership remains limited to exclusively owned code; inherited MIT and mandatory third-party notices remain.
- GitHub branch `fix/production-verification` contains ongoing verified fixes. No green final main/release SHA or launch approval exists. Full web verification still hits its outer process deadline; live model, professional applications, signed releases and owned external infrastructure remain unverified.

## Direct continuation and verified fixes — 2026-12-05

All delegated work has been taken over directly. Unfinished fixtures were repaired and independently rerun; failed attempts remain preserved as evidence. No new subagents are used.

- Dashboard full suite: 86 files, 641 tests passed, zero failed. The earlier outer-timeout result is superseded only by this completed run (207.45 seconds).
- Native desktop changed-file batch: 269 passed, 47 native-platform skips. Earlier Windows preflight proof: 21 passed, including actual descendant process termination. Termination now joins an asynchronous native tree-kill instead of blocking Electron. macOS case-sensitive fixtures use a real isolated filesystem; native cloud rerun remains required.
- PM/plugin batch: seven files passed 76 tests; the eighth had one cache-path assertion failure. Corrected that assertion to verify actual filesystem identity; the entire eighth file then passed 35 tests with one existing skip. The combined earlier failed run is not presented as a single green run. Core identity, deep Windows paths/cache, archive metadata handle closure and plugin survival fixes are committed.
- Direct backend verification: seven files, 77 passed, five existing platform skips. A real child regression proved the migration crash-test helper patched the wrong module binding; it now reaches its fake backend through the actual CLI. POSIX crash/kill verification remains a cloud requirement.
- Skill restore archive regression reproduced an out-of-tree Windows write inside an isolated test directory. Fixed portable path validation; backup/recovery siblings: 29 passed, one existing skip.
- Artifact-viewer DOM regressions: two failed before the fix and two passed after. URL labels use text nodes and network URL schemes are validated; no imported markup is rendered.
- Main branch protection is verified: strict required checks, administrator enforcement, linear history, resolved conversations, no force pushes or deletion. Required contexts: CI aggregate, OSV scan, complete-history secret scan and both CodeQL languages.
- Thirty-two workflow runner/action migrations are committed; 13 obsolete repository guards now target the actual repository. Required-gate contracts: 147 passed. Full actionlint has an acknowledged parser-version limitation for GitHub's current cache-mode property; valid cache isolation was retained.
- Five critical scanner candidates received exact source/test-reviewed false-positive dispositions. Three genuine critical-category validation defects were fixed in the branch and await final-main analysis; they were not dismissed as false positives. Latest remote inventory: 1819 open code-scanning alerts, including 1818 CodeQL candidates and one OSV maintenance finding; 2 Dependabot alerts remain on unchanged main. The desktop dependency manifest is corrected in the branch. No claim of zero outstanding vulnerabilities or complete triage is made.
- Docs cloud build independently exposed an orphaned testimonial component whose dataset had been removed. Removed the promotional pages, component and navigation links; fresh docs build is pending. Mandatory licenses and attribution remain intact.

Acceptance remains 2/12 complete groups (16.7%), measured against the established release groups, not a product-quality estimate. Source branch at this record: `724bb1af7e2298ff5892c4cdd08d027b4933d5d8`; main remains `9f6242b8a939002dfa8fce7856db3f0f710a5048`. PR 16 remains a draft. No final launch SHA, merge acceptance or production-ready claim exists.

Remaining actionable work includes complete scanner triage, fresh full cloud suites, further discovered implementation failures, valid registry/publication configuration, customer documentation and comprehensive live feature acceptance. External constraints include owned signing/Store credentials, production model/integration credentials, professional applications/hardware and supported interactive OS sessions. The inactive locked chrono maintenance advisory has no safe upstream patched version; no ignore or security-gate waiver has been introduced.

## Native follow-through and fresh CI evidence — 2026-12-05

Source checkpoint: `e9e6181880ea5061b0954cccfe132152ecfa37a9`. Main remains `9f6242b8a939002dfa8fce7856db3f0f710a5048`. PR 16 remains unmerged and draft. Acceptance remains 2/12 groups (16.7%); the full checklist and security acceptance are incomplete.

- CI run 47522455646 finished with 11 failed jobs. Complete failed-job logs were independently collected; passing individual suites are not a passing aggregate. Both native TUI lanes passed 2,072 tests with four existing skips each. Additional desktop, Python, approval-performance and deployment failures remain under repair.
- New native desktop path/payload batch: three files, 97 passed, eight platform skips. Fixtures now canonicalize actual temporary paths and expect the actual 15-byte payload; macOS execution still needs the next cloud run.
- Native GUI launcher suite: 65 passed, 27 platform skips. Current bundle casing and previous OCADE bundle casing resolve to the actual file; Windows command-custody and detached-launch fixtures now exercise the correct host path. Added macOS-only current/previous casing contracts for the cloud lane.
- Backup suite: 83 passed, nine platform skips. Corrected the canonical root source-tree exclusion in both manual and automatic backup walks; nested same-named skill data remains included. Fixed native path, profile-wrapper and isolated-clock assertions without dropping their behavior contracts.
- Windows credential restore privacy reproduced a missing protected DACL before the change. Restores now use the existing private staging-file primitive and request it for external credential-shaped members. Native privacy/restore siblings: four files, 25 passed, six POSIX skips. Real Windows security-descriptor assertions verify owner/SYSTEM/Administrators access and protected inheritance.
- Termux/APT contracts passed 25 tests after correcting the package pool letter and using the existing long-path primitive for immutable index writes. Windows process setup contracts passed eight tests using the actual primary-thread suspend count; ARM cloud verification remains required. Docker FTS trigram self-test now uses a fragment of OCADE; new full images remain pending.
- Root test TypeScript and artifact-viewer tests passed after declaring the DOM types dependency. A fresh dependency audit exposed the moderate glob advisory GHSA-c6wh-w8c3-cv3g on transitive legacy glob 7.2.3. Its applicability and compatible remediation remain unresolved; the audit is not represented as green. The chrono maintenance finding remains unresolved.
- Consolidated launcher publication: 34 passed, 37 foreign-platform skips locally; native POSIX verification remains required. The renamed lockfile also requires a newly computed Nix dependency hash; no fabricated hash or integrity waiver was introduced.

No release approval, green final-main SHA, complete security disposition or production-readiness claim exists. Signing/Store credentials, live model/integration credentials, owned release hosting and professional-application/hardware acceptance remain external constraints.
