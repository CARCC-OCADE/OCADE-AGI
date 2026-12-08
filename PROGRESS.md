# Production execution progress

## Account portal and six native targets — 7 December, 23:19 IST

- Deployed narrow Cloudflare `ocade-account` at https://ocade.in/account/usage. Root customer app stays on ocade-web. Worker contains public assets/publishable configuration only; no secret or storage binding. workers.dev and previews are disabled.
- Actual public-browser cross-tab login works through the existing Supabase login. Free percentage-only usage, reset times, trusted-test unlimited state and rejection of editable metadata escalation pass. Owner/test-only BYOK preview passes invalid-key refusal, input clearing, no browser key persistence, masked display and confirmed deletion/included-access restoration. Valid customer-key inference and general BYOK access remain incomplete.
- Official Supabase SDK preflight regression is proven red/green; provider-key API v2 adds x-client-info without changing identity/owner restrictions. Production bundle is `0bee42a9a29bec58504961c11d08d3d9a66d9cda97c07743a5e6704ad2707e6b`.
- All six native keychain jobs pass at 1c9cd923 in run 47879111183, including Windows ARM64. Probe enumerates ACLs directly as SIDs, retaining permission/encryption checks and writer bounds. This does not verify signed installers or remote PC control.
- All 23 repository checks pass across 625 measured files. Portal types/lint/build and 12 focused portal/provider contracts pass. Initial full JS rerun failed; the corrected final run passes with the selected Python environment and child subreaper, retaining every signal assertion: Test Files  58 passed (58);       Tests  348 passed | 1 skipped (349). Types/lint pass with zero errors/three style warnings. Hosted release acceptance remains incomplete.
- Two new tagged synthetic users and private credential/session files are removed. Readback preserves six original users, 42/42 RLS tables, zero credential rows and zero provider fixture secrets.
- Updated the installer lock with verified official Cargo: serde_json 1.0.154 → 1.0.157 addresses two newly reported advisories; locked/offline resolution and metadata pass. Hosted rescan 47884664268 confirms both serde_json findings cleared. Only chrono RUSTSEC-2026-0543 remains in OSV; build acceptance is pending and the security gate still fails.
- Counts remain 661/663 historical scoped records and 8/50 launch requirements verified: two original and 42 launch requirements remain. Main unchanged, PR16 draft, commercial launch not accepted.

## Earlier checkpoint — 7 December, 22:47 IST

- Verified pushed code checkpoint `bdee7e804f8cebeb8eb9e8664cc3af40fc169c8e`; main is unchanged and PR #16 stays draft.
- Production v16 returns 200 with actual model tokens/usage and “I am OCADE.” All seven executable
  files exactly match deployed readback. Owner/test BYOK remains an internal preview.
- Synthetic auth cleanup is complete. Independent checks show six original users, 42/42 public
  tables with RLS, zero key records and zero encrypted fixture secrets. Old test auth/key access
  is rejected, and credential/session files are removed.
- Current native receipts pass Linux x64, Linux ARM64, Windows x64 and both macOS architectures. Windows ARM still times out during protected PowerShell creation and is not passed.
- Handoff prompt/report are refreshed. A hash-manifest partial-source archive is prepared for
  Claude; it contains no private auth/test-evidence files. Scanner flags were reviewed as
  non-secret request/storage identifiers, deterministic test data and public client keys.
- Remaining counts: two original aggregate records; 42 of 50 additional requirements unfinished.
  No signed installers, live web-to-PC execution, final-main acceptance or commercial readiness.

## Approved quotas and protected BYOK — 7 December, 22:30 IST

- Production intelligence is now version 16, with the same verified bundle as the protected
  candidate. Owner/test-only key-management API version 1 is deployed. Customer BYOK UI and a
  dedicated valid customer-key journey remain incomplete; ordinary customer access stays disabled.
- Encrypted Vault round-trip/isolation/replacement/revocation tests pass. Actual invalid-key
  requests refuse without using company credentials; revocation removes encrypted test secrets;
  default model inference works again afterward. A real empty-204 transport bug is fixed.
- Approved business policy is enforced by actual public Supabase permit functions: Free 28 Chat /
  8 Work separately, weekly shared 228; Pro shared online 88 and weekly 828, INR 1888/month in
  the usage view; independent Offline 100/unlimited guards. Rolled-back boundary tests also prove
  duplicate execution/charge prevention and rejection of staff self-escalation. Owner and
  server-authorized test exceptions are unlimited; editable customer metadata cannot grant them.
- The new authenticated usage API returns percentages/reset times, but the main frontend still
  displays legacy raw counts and old allowance labels. Offline customer-device allocation and
  positive owner/staff UI acceptance remain pending.
- Integration tracking adds the eight newly approved quota requirements: five backend requirements
  verified, three incomplete. Combined scope is now 50 requirements: eight verified, 42 unfinished.
  Original historical 663 counts remain 661 scoped / two aggregate records unfinished.
- Full root JavaScript check passes 341 tests / one host skip, types and lint. Final transport and
  preview changes separately pass 14 contracts, types and frozen Deno checks. All 23 repository
  checks pass across 619 measured files. No secrets found in the new Supabase source scan.
- Windows x64 native keychain verification passes. Linux proper-runtime installation and Windows
  ARM cold-start corrections are implemented and await hosted rerun; no unsupported pass is claimed.
- A temporary company-key copy route was rejected by automatic approval review and abandoned;
  it was never deployed. Existing company keys remain server-side and unchanged. No R2 or staging
  resources were touched, and no customer records were deleted. One tagged synthetic auth account
  remains for final cleanup. Commercial launch is still not accepted.

## Production model repair — 7 December, 21:35 IST

- Pushed repair `139771cdb3d58e2fdb4f36b33a3878f8514edaa5` independently matches origin.
  Production `ocade-intelligence` version 15 is deployed with JWT verification enabled.
  Every executable file returned by deployment readback matches the committed source exactly.
- Direct live inference passes with real token usage and final output. Anonymous calls return
  401; replayed permits return 409. The permit is durably claimed, finalized and charged once.
- The actual ocade.in browser login form signs in the synthetic ordinary account through
  Supabase directly. Chat returns “I am OCADE.” through the real live function. Both messages
  persist in Supabase and the history restores the answer after reload. Sign out returns 204,
  survives reload and hides the account's private history. The root route starts a fresh
  composer on reload; restoring a conversation uses its history entry.
- Hosted Deno frozen-lock verification and all six public endpoint checks pass at this commit.
  All 23 local repository checks pass across 614 changed files, without health findings.
- Both macOS Intel and ARM64 native keychain jobs pass, including the focused real STOP tests.
  Windows x64 fails restoration after the fixture's immediate app.exit; the fixture now uses
  the product's graceful app.quit lifecycle and explicitly isolates sessionData. Linux fails
  because the downloaded Chromium sandbox helper lacks installation ownership. The workflow
  now installs the locked helper into a root-owned directory instead of disabling sandboxing.
  These corrections await hosted verification; Windows ARM64 has not completed.
- Login, inference and history evidence do not establish Google consent, customer email
  verification, secure BYOK, signed installers or website-to-PC execution. Launch is not accepted.

## Live integration checks — 7 December, 21:20 IST

- Latest owner constraints: no Lovable; Cloudflare hosts the site; production Supabase
  owns login, customer data and customer storage. Do not touch R2. Staging remains unused.
- Direct authenticated requests to production Supabase pass synthetic non-admin login,
  identity, token refresh and profile isolation. Google is configured and its authorization
  redirect reaches accounts.google.com. Actual Google consent and email verification are untested.
  The owner declined credential/session processing through Cloudflare Browser Rendering;
  authenticated browser checks are not claimed.
- The original live Gemini default returns 503/UNAVAILABLE. Existing primary credentials
  successfully generate with pinned Gemini 3.5 Flash Lite. The candidate intelligence handler
  passes real authenticated SSE generation, usage and final events and answers “I am OCADE.”
  on a separate JWT-protected verification function. The live function is still unchanged.
  No provider key was exposed or rotated, and no Google quota was bypassed.
- Six intelligence boundary contracts pass; typechecking and lint pass. They cover stable
  branding/history, auth/permit refusal, no key rotation for quota, key-local failover,
  sources/tool calls/usage, and blocked/truncated streams without false completion.
- Fresh ee4baaead5 CI passes all 17 JavaScript legs and their aggregate, native Windows SDK,
  five PM bundle targets, Security, Nix, Docker, Termux and the sandbox image. The overall
  required aggregate fails: macOS STOP fingerprint mismatch and cancelled Python/E2E jobs.
- Native keychain fixture/workflow implementation and corrected unsigned public probe are
  ready for hosted verification. Local workflow/clean-worktree/STOP tests pass 14 tests.
  Native keychain, signed installer and web-to-PC acceptance are still pending.

## Continuation — 2026-12-07 (Asia/Calcutta)

**661/663 scoped checklist records verified (99.70%); 2 remain pending.** This consists of
195 local receipts and 466 hosted receipts, not final-main acceptance or 661 completed customer features.
The separate integration checklist and release acceptance (2/12 groups) remain incomplete.

- Pushed checkpoint `ee4baaead5f9453369798a63ba695a0537add5ea` independently matches origin.
  All enabled commit hooks pass. Hosted CI for this checkpoint is still running.
  The correctly provisioned complete root JavaScript check passes all 324 tests (one host skip),
  types and lint (zero errors, two warnings). Five live Linux E2E contracts now pass: both
  clarification batch sizes, plugin catalog install/adoption, fenced history refresh and active
  connection version identity. Legacy profile-rail/Bot Mode fixtures now explicitly select the
  supported classic shell; default dashboard chat/onboarding tests keep the current presentation.
  Six further real Linux contracts pass: both stale/pushed display-status cases and all four
  two-gateway profile-rail cases. The gateway-owned approval journey and repeated provider-owner
  configuration across two gateways also pass; complete hosted E2E acceptance remains pending.
- Fresh hosted checkpoint `b101377e` passes every mandatory JavaScript matrix leg and its aggregate,
  including all eight exhaustive Desktop UI shards. PM bundles pass on all five targets, including
  native Windows ARM64; Windows bundle SDK also passes. These are not signed Companion installers.
  Python shard 2 exposes a stale workflow-step display-name assertion after the matrix split. The
  corrected test locates the execution step by its workspace input and still executes the real cache
  cleanup against restored fixture trees; its local regression passes. Workflow graph and clean-worktree
  contracts pass 11 tests. Linux E2E remains cancelled; other Python shards are still being collected.
- Added a bounded, credential-free public endpoint smoke workflow and receipt for canonical HTTPS,
  metadata identity, unsigned device rejection and Supabase API-key enforcement. Three behavior
  contracts pass. This does not establish login, OAuth authorization, RLS isolation or website-to-PC execution.
- Recovered and inventoried all 144 deployed Worker modules (4,350,166 bytes) into a private
  backup, with a hash for each module. There are no source maps; this preserves compiled server
  artifacts, not the editable customer application, browser assets or a verified complete restore.
  The deployed intelligence function was also recovered privately and scanned without exposing keys.
- All 23 repository checks pass again, covering 572 changed files with no health findings.
- The new full root JavaScript attempt failed: 33 tests failed while workspace storage filled and
  the selected Python interpreter was omitted from that invocation. It is not counted as passing.
  Reclaimed the task-owned local Rust toolchain after hosted Rust verification; no repository or
  customer data was deleted. The later correctly provisioned root rerun passes all 324 tests.
- The live Linux Desktop boot reaches a real gateway and passes preload, ready-state and screenshot
  checks after the harness follows the welcome/style UI. A stale busy-button expectation was corrected
  to the implemented accessible redirect label; all three chat E2E tests then pass, including independently
  witnessed mock-provider prompts, transcript completion, queue and cancellation controls. The complete
  84-test desktop E2E attempt was stopped at storage exhaustion: 12 passed, seven failed, two interrupted,
  one skipped and 62 not run. The batch-history selector and unfenced test metadata write are repaired;
  their focused reruns and remaining failures are pending. This is local Desktop evidence, not website-to-PC acceptance.
- The hosted JavaScript workflow now discovers every workspace check into mandatory matrix legs and
  exhaustively partitions Desktop UI into eight Vitest shards, keeping the 30-minute limit and all
  assertions. A final aggregate preserves the original required-check name and refuses any failed/skipped
  plan or check set. Matrix behavior tests pass; workflow graph/clean-worktree contracts pass 11 tests.
- Independently read hosted failure logs: shared exports had three lint errors and Desktop had 327.
  Existing ESLint sorting fixes clear all 330 errors without changing rules; 921 Desktop warnings and
  13 shared warnings remain non-blocking. AST comparison confirms 297 renderer/shared files only
  reorder imports/exports. Shared full check passes 226 tests, types and lint. Companion security/native
  consent batch passes seven tests with one Windows-only skip. The completed Desktop build includes
  the explicit connection mode. Real Linux boot/chat verification is now running against the native
  display, using a task-owned isolated home and mock inference provider.
- Fresh `6c697992` hosted CI passes native frontend contracts on Windows and macOS, Python shards
  1/2/3/4/5/6, native Python lanes, Rust, catalog, installer protocols and real SSH/Docker contracts.
  All six Python shards passed. Linux desktop E2E and the aggregate JavaScript lane timed out;
  neither is counted as passing. E2E artifacts show the setup screen blocks composer access:
  CI's PM interpreter lives outside the source checkout, while the fixture did not select it.
  The fixture now explicitly passes the harness interpreter through the existing developer override.
- Added an explicit `--companion` native tray connection mode, using the production P-256 protocol,
  encrypted OS-keyring identity, monotonic signatures, native pairing consent and local key revocation.
  It advertises no execution capabilities and refuses all remote commands. Contract tests include
  encrypted restoration, broker-command refusal, insecure-keyring refusal, native consent cancellation
  and offline disconnect. Live pairing, native keychains, signed installers and task execution remain
  unverified. This partial implementation is tracked separately from the original 663 records.
- Root JavaScript check now passes 322 tests with one host skip, plus types and lint.
- Hosted `77f21125` CI now confirms macOS-only, Windows-only (x64 and both ARM64 shards), Python shards
  1/4/6, catalog, Rust, docs, repository guards, installer protocols and real SSH/Docker tests pass.
  Nix, Docker and Security workflows pass. Scanner execution success does not dispose of CodeQL alerts.
- Earlier `77f21125` Windows native file receipts covered 51 records while that job failed its CWD
  teardown. The corrected teardown awaits process/pipe closure and retries only cleanup removal;
  its Windows locking assertion remains. The fresh `6c697992` Windows native job passes.
- Repaired fixture input/expectation mismatches and patched the migration collaborator where looked up.
  Corrected the Termux upgrade command to the actual shipped `ocade` package. Seven Python files pass
  345 tests with nine native skips; OAuth CIMD adds 48 passed. Full affected cloud shards must rerun.
- Complete TUI check passes: build, typecheck, generated-key freshness, 2,076 tests, lint zero errors /
  two warnings. Full desktop UI baseline completed: 16,716 passed / 58 failed; repaired product spelling
  and restored the omitted release-notes control. The final 24-file repair rerun passes all 396 tests; the release-notes sibling batch passes 40 tests.
  Latest desktop typechecking and all 23 repository checks also pass.
- Added the narrow public OAuth metadata Worker: exact-route deployment `ocade-oauth-metadata`, no
  secrets/bindings or execution capability; application catch-all routes stay on `ocade-web`. Handler
  contracts and compiled artifact pass. Independent API readback matches every uploaded source byte;
  workers.dev and preview URLs are disabled. Public HTTPS remains unverified: proxy CONNECT returns 403.
  Existing Supabase integration secrets and all customer records are preserved.

## Production integration continuation — 2026-12-06

Latest verification after pushed checkpoint `77f21125cd4e7afc91ed8c6ade79f2b3a0184714`:

- Full Linux desktop native project: **471 files / 4,663 tests passed**, nine files / 56 native-host skips.
  The task-local subreaper supplies normal child reaping; assertions remain unchanged. Explicit fixture chmod
  establishes the intended loose/executable permissions independently of the host's restrictive `0077` umask.
  Corrected the rollback fixture to use the shipped `OCADE.exe` default. Focused batch: 90 passed; native helper: two passed.
- Desktop typechecking passes with a 4 GB Node heap. The earlier default-heap attempt exhausted Node memory;
  it is not counted as a pass. Full desktop UI tests are running.
- Hosted Termux verifies all **2,076 TUI tests** but then exposes 28 import-order lint errors. Applied the existing
  lint formatter without changing rules; a complete TUI check is rerunning. Hosted Nix dependency hash now passes.
- A real Linux scratch-editor exercise through `CuaDriverBackend` discovers the window, captures its accessibility
  tree and screenshot, types text, saves, independently reads the exact file bytes and closes the editor. Background
  input was correctly refused; the documented foreground route succeeds on this task-owned window. Fresh screenshots
  independently show the result. With the actual desktop display and session bus, driver doctor reports `ok`.
  These are local backend checks, **not** Companion pairing or website-to-PC acceptance. Shared CUA initialization still fails.
- GitHub release listing is empty. Signing-secret metadata is inaccessible (HTTP 403); this does not prove that
  the account has no signing secrets. No signing capability is verified in the available execution context.
- Added 54 previously pending native-failure records with positive passing-file receipts: **185/663 (27.90%)**
  locally validated records. Host-skipped files stay pending; repeated failure records are not distinct product features.


Follow-up evidence on pushed repair checkpoint `3a45ad4105e1e2c8e9fb5ff146033f1fc9e11d13`:

- Hosted OSV run `47635677930` independently confirms **31/32 prior advisories resolved**. The sole remaining
  finding is inactive locked chrono `RUSTSEC-2026-0543`, with no patched release. Gate remains failed; no ignore added.
- Full local and hosted root JavaScript suites each pass **320 tests, one host skip**. The local signal checks run
  under a task-local child reaper because the container's PID 1 retains zombies. Assertions and deadlines are unchanged.
- Full human-only approval suite passes **22 tests**. The fallback matrix now explicitly exhausts its test-local parser
  budget instead of relying on a historical padding threshold; the production budget is unchanged. All eight matrix
  cases pass, including their no-callback hard-refusal assertions.
- Production Supabase migration `20261206100231` adds three actor foreign-key indexes on zero/three-row operational
  tables, with short lock and statement deadlines. Catalog readback proves each index valid/ready. Performance advisor:
  zero unindexed foreign keys. No customer records, grants or policies changed. Security advisor still reports existing
  definer-function review items and disabled leaked-password protection; those are not represented as resolved.
- Hosted Nix produced the new measured pnpm-store hash; copied that exact value into `nix/pnpm-deps-hash`. The full
  Nix rerun remains required. Hosted Termux's root tests pass, then its TUI check exposes a stale generated key order;
  regenerated the two-line ordering change and independently passed `i18n:keys:check`. Full prepared Linux TUI:
  **269 files, 2,076 passed, zero failed/skipped**. Earlier missing Ink build/Python PATH runs are not counted as passes.
- Current branch cloud receipts include passing repository guards, docs, bootstrap protocols, Python lints, native macOS
  frontend contracts, real SSH/Docker integration and Rust tests. Aggregate, full native/Python lanes and security review
  are still incomplete. PR 16 remains draft; no main merge or new website deployment.
- The pinned Linux driver launches and reports supported platform/active MCP session, but X11 inspection/injection and
  capture fail because the display is unreachable. Shared desktop initialization also failed. This is not Linux interactive
  acceptance and does not demonstrate website-to-computer execution.

Work is direct, without subagents. Source checkpoint on entry: `5fe3b68f0e007db93c634f3253f98bcc58954512`.
Launch remains unaccepted. The original checklist now has **185/663 records (27.90%)** with scoped local evidence;
this adds 104 records, including repeated lane failures, not 50 independently completed product features.
Original native lanes and final-main acceptance remain pending. Release acceptance remains 2/12 groups (16.7%).
Additional requirements are tracked separately in `PRODUCTION_INTEGRATION_REQUIREMENTS.json`.

- Inventoried all 25,873 tracked files (281,596,102 bytes) and parsed 2,681 implementation Python modules.
  This is a source map, not a claim of exhaustive manual review or complete feature acceptance.
- Fixed official-repository detection in the POSIX installer: its input was lowercased but compared with an uppercase pattern,
  silently selecting main instead of the stable release. All nine stable-install scenarios now pass.
- Recovered the p5.js exporter and export guide excluded by the broad `export*` ignore rule, with immutable upstream
  provenance, original MIT terms and exact hashes. Existing sandbox and file-boundary contracts pass; no new core tool added.
- Corrected mismatched notarization, encoded-MSIX, push-URL, Termux, attribution and legacy-runner fixtures while retaining
  their behavioral assertions. Repaired CLI installer guidance using independently fetched canonical GitHub script URLs.
  The eight-file Python reproduction changed from 21 failed tests to **94 passed**; notarization tests: **7 passed**.
- PM relocked filelock from 4.2.6 to 4.3.0; PyPI upload date 2026-11-22 satisfies the three-day release quarantine.
  Fresh trace-upload environment imports huggingface-hub, rejects cross-process lock overlap and reacquires the released lock.
  Removed glob 7 from the workspace graph using glob 14.0.7 and narrow lock-bound callback/Promise adapters in three
  packaging dependencies. Actual ASAR archive bytes and async/sync deletion contracts: **3 passed**. No advisory ignore added.
- Fresh npm registry audit: **zero advisories across 1,190 dependencies**. This is not an OSV or source-code security pass.
  Local OSV 2.3.8 scans all six authoritative locks but its API query is blocked by the workspace's network policy.
  The authenticated CLI's CodeQL alert API returns HTTP 403. The inactive locked chrono maintenance finding remains unresolved.
- Full dashboard check passes: types, **641 tests**, lint zero errors (29 warnings). Repository checker: **23 checks passed**,
  code health zero blocking/advisory findings. Icon and updater siblings: **17 passed** with the prepared Python on PATH.
  Full root JS initially reports 311 passed, six failures: two Python-environment failures subsequently pass, while four
  signal/process-group checks then pass under a proper child reaper (41/41 dependency-preparation tests).
  No test assertions or timeouts were changed. Eight native packaging files: 61 passed, two host skips.
  PM compatibility batch passes 24 tests but four additional build cases fail while trying to download tools without a proxy
  inside the hermetic test environment; this is an incomplete full PM result, not a passing suite.
- Production Supabase `sazhgaisyhkdbrooycdv` is healthy: 40 public tables, all RLS-enabled; both storage buckets private;
  138 migrations. Rolled-back SQL-role checks with injected claims pass for two non-staff accounts across 21 readable
  user_id tables plus profiles. These checks do not verify signup, login, JWT validation or browser isolation.
  No customer data or schema removed. Backup restore verification is still required before any obsolete-data removal.
- Cloudflare API confirms both production hostname routes to `ocade-web`, observability and existing deployment history.
  Private model bucket has managed public access disabled and no custom domains. Existing secret values were neither read
  nor rotated. The production TanStack/Nitro application is distinct from this repository's local dashboard and Docusaurus site;
  its editable source and deployment integration have not been established here. No Workers Builds trigger exists.

Internal work remains: complete source/security review, native/full-suite failures, production frontend/engine integration,
Companion implementation and all live customer acceptance. External constraints include pending network-host approval,
security-alert API permissions, signing credentials and interactive Windows/macOS test systems. No merge, production
replacement, signed release, zero-vulnerability claim or website-to-PC acceptance is authorized by these scoped receipts.

Status: active; launch readiness not established. Public upload is gated on a clean secrets/personal-data review.

## Acceptance tracking

Progress uses 12 equally weighted acceptance groups. Verified complete: 1/12 (8.3%). Partial work is not counted as complete.

- [x] Recoverable source backup created and local Git main/origin initialized. This is a new import baseline, not recovered upstream history.
- [ ] Public repository creation, remote authentication, initial sanitized commit/push and independent remote-SHA verification.
- [ ] All distributable source scanned; credentials and unnecessary personal records excluded.
- [ ] All dependency advisories across all relevant locks resolved and independently rescanned.
- [ ] Python implementation/platform failures resolved with behavioral evidence.
- [ ] JavaScript and frontend gates green.
- [ ] External plugins validated against supported APIs.
- [ ] Authentication/OAuth and owned backend infrastructure verified.
- [ ] Real computer/browser and professional-application workflows validated.
- [ ] Windows/macOS/Linux CI and required Actions green.
- [ ] Measured performance, memory and reliability targets met.
- [ ] Verified signed build/release and complete installation/customer documentation.

## Current evidence and blockers

- GitHub connector identity is CARCC-OCADE; connector has no repository-creation action. CLI identity is a different account with no organization memberships. Browser repository-creation page requires authentication. No repository has been created or uploaded yet.
- Prior source scan/tests are evidence inputs, not current acceptance. A fresh dependency scan and reproduction are required.
- OCADE_FINAL_REPORT.md is absent. OCADE_MASTER_AUDIT.md and REBRAND_REPORT.md exist; their earlier completion claims are superseded where contradicted by fresh results.
- Primary LICENSE remains scoped to exclusively owned material; inherited and third-party licenses remain. Creating a repository/commit does not transfer third-party ownership.
- Cross-platform hardware, provider credentials, OAuth registrations and CARCC-controlled service/signing infrastructure are not established by this checkout.

## Execution sequence

1. Sanitize distribution and produce redacted security receipts; create truthful import baseline.
2. Reproduce platform failures and vulnerable dependency graph; fix shared owners and update locks through project tooling.
3. Run focused checks, then complete release gates; commit coherent verified fixes.
4. Push once correct-account creation/write access and publication scan are verified; monitor Actions while continuing independent local work.
5. Record exact tested commit, limitations and evidence in PRODUCTION_READINESS_REPORT.md. Never mark a skipped/unavailable acceptance task complete.

## Verified implementation progress — 2026-12-04

- Recoverable backup: 29,231 files; archive CRC verified. New main-branch import baseline committed as `6ca525da7fea7645149a35c6080ec28e7793698b`; nothing pushed.
- Workspace advisory baseline: 31 records (1 critical, 24 high, 6 moderate). Updated locked dependencies; fresh pnpm audit reports zero advisories.
- Independently queried 1,771 unique package/version pairs from the Python and three standalone npm locks: zero OSV matches, zero query errors after remediation. Rust is not covered: no Cargo lock/toolchain is available yet.
- Restored a mistakenly rebranded operational speech dependency URL to its verified upstream repository and exact commit; PM relock and a fresh isolated test environment succeeded.
- Fresh TypeScript checks and web production build passed with the patched workspace lock. Current JavaScript rerun has two timeout failures; no successful full-suite claim.
- Backend reproduction: 13 failures. Current native-host run: 214 passed, 2 failed, 4 platform skips across four files. The two remaining failures exposed additional shared writers inheriting Windows ACLs; fixes are under test.
- Native Windows private-file creation and exclusivity tests passed. Driver subprocess sanitizer regression was reproduced before the fix and passed after it.
- Actual pinned computer driver doctor reports healthy Windows UI Automation. Registered application-list tool returned real application results, with a WinRT query warning and 99.14 seconds elapsed; latency and UWP completeness are not accepted.
- Default secret rules remain enabled. Full Git-history scanner has 540 unresolved candidate findings after narrowly reviewed public-asset exceptions; publication is still blocked pending review. Counts include possible false positives, not 540 confirmed credentials.
- Commit hooks remain enabled. A shell quoting defect in paths containing spaces was corrected; the next hook attempt exposed bootstrap interpreter discovery failure. No bypass used; follow-up commits are not yet established.
- Added blocking vulnerability scanning and ecosystem dependency-update configuration locally; Actions have not run remotely.

Verified complete acceptance groups remain 1/12 (8.3%). Dependency remediation is partial until Rust and supported optional/plugin distributions are covered. Passing targeted tests does not satisfy the full Python, feature or release gates.

## Subsequent verification

- Windows remediation committed with enabled hooks: `8d397c816d723da925ceca1bd21c3f782f95ffe0`. Hook Ruff and generated-shim checks passed. No push.
- Credential-writer siblings passed: nine tests, one foreign-platform skip. Desktop production build completed successfully; dirty-source stamp prevents release acceptance.
- Root JavaScript run hit its 900-second process deadline under host memory pressure; counted incomplete/failed. An isolated rerun of the Git case-collision file passed 11 tests with four existing platform skips, without changing deadlines or assertions.
- Full Python run was interrupted after memory pressure; first completed file passed 106 tests with five platform skips. It is not a full-suite pass and must be rescheduled serially.
- Strict desktop release-gate regressions reproduced three failures. After enabling the application E2E lane and removing its skipped-release exemption, 138 gate tests passed.
- Snapshot checks exposed `.gitattributes` being converted to CRLF under Windows Git configuration. Added an explicit LF checkout rule; independent recheck is pending. A line-ending inventory process also timed out during the overloaded snapshot run.
- Independent tracked distribution inventory: 25,838 files, 281,602,042 bytes, 5,622,029 text lines at that snapshot. It found 13,491 legacy-term lines across 3,443 files, including external provider/model IDs, third-party catalog URLs and tests; they are not all unintended branding. No zero-reference claim is made.
- Actionlint 1.7.12 identified the inherited disabled E2E condition and does not understand the current documented GitHub `cache-mode` property. The disabled E2E condition was repaired; valid cache isolation settings were retained rather than removed to appease an outdated validator.

## GitHub access and expanded verification — 2026-12-04

- CLI authentication changed to CARCC-OCADE. Created the public `CARCC-OCADE/OCADE-AGI` repository; ADMIN access and default branch main verified. No source uploaded yet; no Actions runs exist.
- Provider secret scanning and push protection are enabled. Enabled Dependabot alerts and automatic security updates. Requests for non-provider patterns and automatic validity checks have not taken effect; these are not claimed enabled.
- Serial root JavaScript: 49 files passed, 280 tests passed, 34 existing skips; 228.76 seconds process duration. No assertion/deadline weakening.
- Expanded desktop native tests: 4,404 passed, 60 failed, 240 skipped across 477 files. Web: 634 passed, two failed. TUI: 2,060 passed, 11 failed. Desktop UI reached the 3,600-second process deadline; incomplete, not passed.
- Fixed both web branding/base-path fixtures; 23 focused tests passed. Fixed TUI branding, locale-independent expectations, actual filesystem failure/retry tests and native terminal configuration; 39 focused tests passed.
- Native SIGCONT test now preserves Windows' lack of that signal handler and POSIX re-report verification. With the first test no longer leaking a mounted renderer, all 13 resume tests pass.
- Actual native ACL inspection reproduced permissive image-cache access. Added protected-file creation through the existing managed Python helper architecture, shipping the helper with TUI build inputs. Four actual image-staging tests now pass, including native ACL inspection; no execution-policy bypass.
- Generated the missing Rust application lock: 530 registry package versions scanned. Four matches are unmaintained-package advisories, not patched CVEs: chrono, zbus_names, zvariant and zvariant_derive. Parent chains are serde_with/tauri-utils and tauri-plugin-opener/zbus. All versions are affected; blindly changing version pins cannot remove these maintenance risks. Migration or upstream dependency changes are required; no ignore rule was added.
- Installed Rust 1.100.1 in an isolated tool store and pinned it for the crate. Native `cargo test --locked --lib` reproduced missing MSVC linker `link.exe`; Windows C++ Build Tools or cloud native build verification remains required.
- Repaired 475 obsolete project repository destinations across 247 tracked files, with per-file pre-change backups and exact change receipts. Third-party repository locations were not renamed by this operation.
- Full-history secret review now has 391 candidates after another 149 exact, independently validated public-image UUID occurrences were reviewed. Further fixture/public-identifier review is pending; no blanket file/rule suppression.
- PRODUCTION_CHECKLIST.json records every expanded JavaScript failure. Primary acceptance remains 1/12 (8.3%): no incomplete acceptance group counts as complete.

## Current verification update — 2026-12-04

This section supersedes earlier in-progress counts and authentication blockers.

- Public repository creation and CARCC-OCADE ADMIN access are verified. Source upload is pending final publication scans; remote Actions have not run.
- Commits through `49037eaeb0a97ad6f40c7d36217de652a8b855ad` preserve enabled hooks. Independent snapshot shim and line-ending checks passed.
- Full TUI: 269 files, 2,071 passed, six existing skips, 247.11 seconds. All 11 reproduced TUI failures are resolved. Types and 17 TUI packaging tests passed.
- Desktop identity tests passed in isolation with their unchanged deadlines. Earlier loaded-host timeout is not counted as a pass. Other desktop native/UI failures remain open.
- Required-gate regressions: 148 passed, including native Windows/macOS frontend lanes. New regressions failed against the prior implementation before the gate fix. New workflow syntax checks passed.
- Removed the unused privileged Tauri opener plugin, replacing its only used operation with the same maintained native open implementation. Rust lock shrank from 530 to 500 packages; three unmaintained components were eliminated. The remaining chrono maintenance advisory is present in the lock but absent from normal/build dependency trees with all targets and all features. No advisory ignore was added. Native compilation still needs an available MSVC toolchain or cloud runner.
- Full-history Gitleaks review returned zero unreviewed findings on the then-three-commit history. All 130 unique unresolved values received source-context review. Exact historical fixture/public-value exceptions are documented in SECRET_SCAN_REVIEW.md. Current history and upload diff must still be rescanned.
- Repaired 100 broken provider-portal references across 42 files to the verified functional external service. Restored the live inherited read-only documentation search index after verifying its ACL and successful query. External resource IDs are not CARCC-owned infrastructure.

Acceptance remains 1/12 complete groups (8.3%). No full Python, current desktop, remote Actions, signed release, live professional-app or complete feature acceptance is claimed.

## Public source and cloud verification — 2026-12-05

- Reviewed source pushed to public main at `752e649f6f8e7a18247648f91e5fed77dae596fd`; independent `git ls-remote` matched the local commit. Full six-commit history Gitleaks scan: 251.68 MB, zero unreviewed findings. Actual remote history secret-scanning job passed.
- Initial cloud CI run `47398390527` exposed executable modes lost during the Windows source import: direct POSIX entry points could not execute. Recovered 468 executable modes from actual first-line shebangs and independently checked the index mode for each. No test or security gate was disabled.
- Installer pin generation reproduced drift. The previously invented artifact-mirror domain timed out; the actual external content-addressed mirror returned HTTP 200 for a pinned artifact. Restored that operational service and regenerated both installer fragments from the shared authority. Focused tests: nine passed, two foreign-platform skips.
- Initial OSV cloud scan correctly blocks on the inactive locked chrono maintenance advisory. Dependabot reports zero open vulnerability alerts. Neither result proves absence of unknown vulnerabilities.
- Additional desktop reproduction: nine failures across four files, plus a dynamic-import collection failure in a fifth file. Corrected native path handling, deterministic plugin Git checkout configuration, branding fixture case, packaged-main fixture setup and static import resolution. Five affected/sibling files now pass 120 tests. Windows SDK packaging proof now reaches its real dependency and fails because the SDK is absent locally; cloud Windows proof remains required.

Acceptance: 2/12 equal groups complete (16.7%): recoverable backup/local Git baseline and reviewed public source publication. Ten groups remain incomplete. Remote full suites, advisory resolution, live features, signing and launch verification remain open. This percentage measures the fixed acceptance checklist, not estimated product quality.

## Native state, static scanning and distribution correction — 2026-12-05

- Native credential creation fix committed/pushed as `335ed048`: two native ACL regressions failed before the fix. Current sibling verification: 54 passed, eight existing platform skips. Scoped Electron typecheck and ESLint passed. Full desktop typecheck hit its 240-second local process deadline and is not counted as passing.
- Dashboard configuration path validation: four regressions failed before the fix; all five now pass. Fix committed as `71ed7d7e`; publication is pending the distribution repair batch.
- Initial JavaScript CodeQL scan uploaded 200 findings (117 high, 83 medium). These are scanner candidates, not 200 confirmed exploits. Two native-Map dispatch findings were independently traced to trusted local closures and dismissed as false positives with evidence. Remaining findings require triage. The Python scan is still in progress. PRODUCTION_CHECKLIST.json records the initial inventory; private raw evidence remains outside the repository.
- Public-distribution exclusion was incorrect: three `ocade_constants_scratch*` modules are production scratch-lifecycle code, not temporary development files. Restore all three and remove that ignore rule. Missing modules caused multiple clean-cloud fixture failures. Focused runtime/catalog run after restoration: 38 passed, 26 native-platform skips. The one additional Windows PID expectation was corrected to verify the real live shell-family process and its working directory, preserving protection assertions.
- Generated skill docs were stale: regenerated 185 pages and their catalogs/sidebar. All 99 local icon targets render and pass structural checks. Cloud Linux still reports byte drift while the same pinned local Windows renderer produces no tracked changes; pixel equivalence is unverified. Added diagnostic artifact capture without relaxing the icon gate.
- A full web rerun hit its 300-second process deadline after first-file timeouts. Isolated SessionsPage: five passed with unchanged deadlines/assertions. Cold dynamic-import compilation is being investigated; no current full-web pass is claimed.
- Superseded main and routine dependency-upgrade CI runs were cancelled to release cloud capacity. Cancelled runs are not counted as passing. Required current-main verification remains pending; no tests or security gates were disabled.

The previous 16.7% publication credit was premature because clean-checkout imports exposed missing runtime files. Acceptance returns to 1/12 complete groups (8.3%) until corrected public distribution is independently verified. No launch approval or final release SHA exists.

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

## Direct implementation follow-through — 2026-12-05

Source checkpoint before this record: `d184b254a45d83d320756d6d78be10367fd2a736`. Work continues directly without subagents. Acceptance remains 2/12 release groups (16.7%); this is not completion of the 663-item checklist. Main remains `9f6242b8a939002dfa8fce7856db3f0f710a5048`, and PR 16 remains draft and unmerged. No final launch SHA exists.

- Fresh default-branch security inventory: 1,819 open code-scanning alerts (1,818 CodeQL candidates and one OSV maintenance finding): three critical, 1,525 high, 290 medium, one warning. Two Dependabot alerts remain on unchanged main. Scanner candidates are not all confirmed vulnerabilities; unresolved review blocks security acceptance. No blanket dismissal or security waiver was introduced.
- Redaction failure reproduced disclosure through the standard logging error path. Formatting now fails closed with a fixed safe message, leaving the original record untouched. A separate quadratic whitespace matcher was corrected using non-backtracking runs. Six redaction/URL/log-injection/ACP files passed 455 tests. The isolated worst-case profile decreased from 1.446 seconds to 0.024 seconds; this is a microbenchmark, not an application-wide performance score.
- Approval detection now reuses pure lexical results only inside the existing per-decision budget context. No global decision cache or relaxed production budget was introduced. Windows command quoting, native utility selection, oversized test parameter IDs and measurable CPU-clock sampling were corrected. Completed partitions include 172 passed/one skipped for cleanup contracts and 143 passed for exhaustion/CR contracts. A larger partition still had native fixture failures; the last heredoc run retained two unchanged wall-clock failures. The full approval suite is not declared green.
- Canonical Python distribution discovery was proved red against actual ocade dist-info, then corrected in constants and checkout diagnostics: 67 passed, one skipped. Native bundle path resolution now preserves the filesystem's actual filename casing, with 85 passed/28 platform skips locally. The repaired desktop-entry platform-marker collection passed one test with 64 host skips; native macOS/Linux proof remains required. Launcher foreign-command fixtures retain the unrelated executable and exact-byte preservation contracts: 34 passed/37 host skips.
- Standard hosted Python CI no longer launches 16 workers on smaller runners; the canonical runner chooses the actual CPU count. Required tests and deadlines remain enabled. Nix now uses the exact dependency hash independently computed by its failed fixed-output build; a fresh Nix build remains required. External model identifiers were restored as functional third-party identifiers, with 25 model-family tests passed. SigV4 vectors were independently regenerated using SHA-verified official botocore wheel code; release-branding siblings passed 97 tests.
- CI run 47527816913 completed with 11 failed jobs before these local repairs. Its repository guards, docs, Rust, real SSH/Docker integration and bootstrap lanes passed. All four full Docker image builds (desktop/slim, AMD64/ARM64) succeeded. Image publication was skipped on the pull request. These successes do not make the CI aggregate or release green.
- Created a dedicated empty OCADE release bucket and `https://releases.ocade.in`. Cloudflare reports domain ownership and TLS active, minimum TLS 1.2; an independent HTTPS request succeeds with the expected empty-bucket 404. No model bucket was exposed and no release artifact has been published. The connector cannot access account-token permissions, and GitHub has no upload credentials. Bucket-scoped S3 credentials remain an external release blocker; no managed connector token was extracted. Source/publisher defaults, installer references, documentation and fixtures now target the verified owned endpoint. CDN error-diagnosis contracts passed 103 tests with 13 host skips after correcting the host allowlist.
- Native updater integration passed nine tests in two files on one completed local run. Further verification after the final production-origin change remains pending. Native Windows packaging fixture execution is blocked locally by the absent Windows SDK and the host PowerShell execution policy; five failed local cases are retained as evidence and are not reported as passing. No execution policy was bypassed. Cloud runners must verify these paths.
- A deterministic regression independently reproduced a missing browse deadline during durability setup. The test now passes after arming the existing progress handler before setup and checking the deadline before opening the write transaction. Full sibling verification and native macOS execution remain pending.

Additional completed release-origin verification: six files, 181 tests passed, zero failed (212.5 seconds), including actual HTTP, Git, channel selection and downgrade refusal. The Windows shallow-clone fixture now preserves its read-only Git checkout instead of recursively deleting it. Plugin identity/project matching contracts passed 33 tests with one existing skip; SOUL migration contracts passed four tests.

The latest updater reruns exposed a remaining canary wall-clock deadline failure and subsequent fixture interference; they are not represented as green. Release and retirement workflows are being separated into independently bounded cases while retaining all handoff, retirement, branch and environment assertions. The browse deadline regression passed, but the full sibling batch retained one concurrent-read failure (17 passed, 11 skipped in that file); a focused rerun passed. This race is unresolved rather than assumed fixed by a retry.

Remaining actionable work includes native and full-suite failures, scanner-by-scanner security disposition, the glob 7 advisory and inactive chrono maintenance finding, complete implementation/live-feature acceptance, documentation and final release verification. External blockers include scoped release-upload credentials, signing/Store credentials, live model/integration credentials, professional applications/hardware and supported interactive OS sessions. Neither zero vulnerabilities nor production readiness is claimed.

## Verified follow-up checkpoint — 2026-12-05

Source checkpoint: `2e29288b167266b2909df57e8f81493da3b151f8`. Acceptance remains 2/12 release groups (16.7%). Main is unchanged and PR 16 is unmerged; this is not a launch approval or a final verified release SHA.

- Completed release-origin suite: six files, 181 passed, zero failed in 212.5 seconds. The Windows shallow-clone fixture retains the original read-only Git checkout rather than deleting it. The earlier host-allowlist failure is superseded by a completed rerun, not hidden.
- The updater's stable publication/handoff, canary publication/handoff and retirement-to-source-branch workflows now run independently with the same 30-second per-case deadline and all original assertions retained. Final local run: three passed in 57.64 seconds. Earlier timeout/interference failures remain preserved; native cloud verification is still required.
- Restored inherited configuration fixture provenance using the primary upstream repository at commit `58504aab4a665f1d7f26082de942ab4818bcf514`. Its original manifest Git blob is `09734f9a32ad4a03ef432d8de24484e5dccfd4e9`, independently matching the local manifest. All 49 original SHA-256 pins now match without changing the approved digest. Source attribution, model/provider identifiers and sealed compatibility vectors are intentional legacy-reference exceptions. Cross-platform relative paths use POSIX manifest spelling. Conformance suite: 189 passed. The primary proprietary license does not claim ownership of inherited vectors.
- Native plugin grant failures were traced to filesystem inode IDs rounded through JavaScript Number. Added a deterministic failing full-width-ID contract; the shared identity reader now requests BigInt stats. Final file-grant/IPC/hardening/spelling batch: four files, 110 passed, 22 platform skips. The mount fixture also preserves full-width IDs. Actual cloud Windows verification remains required.
- OAuth prose adaptation reproduced corruption of a source repository address containing uppercase product/company names. All identity replacements now honor address/identifier boundaries. Full adapter suite: 96 passed, one platform skip. Canonical distribution audit and provider-title contracts passed 20 tests. The company-owned `https://ocade.in` independently answered HTTPS 200 with title OCADE; unverified documentation routes have not been blindly redirected.
- Two additional Windows SDK fixture imports were repaired after fresh native cloud logs named missing prepared-packaging and mac-sign-cache modules. Local SDK execution remains blocked by missing native tooling and host execution policy; these repairs are pending cloud proof.
- Fresh CI run 47534768498 at earlier pushed checkpoint `0dde1dae4a92672f39ae2c2b470282ebbf3b2784` exposed the now-repaired native updater, file-ID and fixture-import failures. That run is not green and is not proof of the latest local checkpoint. OSV run 47534768799 still blocks on the inactive locked chrono maintenance advisory, with no patched upstream version. No ignore or gate waiver was added. Prompt-surface rendering on Windows currently fails because its simulated Linux import selects fcntl; this is a verification limitation requiring repair or native Linux rendering, not a passing snapshot check.

Remaining requirements include exhaustive scanner disposition, native/full-suite acceptance, the concurrent browse race, remaining dependency advisories, release credentials/signing and comprehensive live workflows. All earlier external constraints remain unless explicitly superseded. No zero-vulnerability, 100% completion or production-readiness claim is made.

## Checklist reconciliation — 2026-12-05

Independently attached completed local receipts to 39 previously pending records. 52/663 recorded items (7.84%) now have local validation evidence; this counts checklist records, including repeated failures from different lanes, not unique tests. Original native/CI lanes and final-main acceptance remain pending. Release acceptance stays 2/12 groups (16.7%). No completed-main percentage or 100% production-readiness claim is made.

## Checklist reconciliation — 2026-12-06

Independently attached completed local receipts to 29 previously pending records. 81/663 recorded items (12.22%) now have local validation evidence; this counts checklist records, including repeated failures from different lanes, not unique tests. Original native/CI lanes and final-main acceptance remain pending. Release acceptance stays 2/12 groups (16.7%). No completed-main percentage or 100% production-readiness claim is made.

## Deadline verification checkpoint — 2026-12-06

Source verification checkpoint: `f49860e96574378796487f914a1a4f4fec47e9fe`. This identifies the reviewed code; the evidence-only commit follows it. Main remains `9f6242b8a939002dfa8fce7856db3f0f710a5048`, independently checked against the remote. PR 16 is draft and unmerged. No verified launch commit exists. The requested 100% completion and production-readiness conditions are not satisfied.

- Recorded checklist: 81/663 records (12.22%) have scoped local evidence. Original CI/native lanes and final-main acceptance remain pending. Release acceptance remains 2/12 groups (16.7%); these metrics are not a product-quality score.
- Fixed tar 8 API incompatibility in the inherited native installer through a lock-bound pnpm patch. Retained tar 8.0.2 and its security protections. A downgrade to tar 7.5.24 was rejected after OSV returned 19 advisory IDs for that version. Public installer CLI contracts now verify completed output bytes and corrupt-archive rejection. Native extraction/staging siblings: 36 passed, one platform skip. Managed patches are included in Docker, Nix and prepared frontend workspaces; a real missing-output regression failed before the workspace-mirroring fix. Frontend builder siblings: 22 passed.
- Live Windows x64 proof fetched the genuine get-windows 9.3.0 prebuilt, staged a 160,768-byte Windows binary and successfully observed native windows and an active window. SHA-256: `528cf76b3d7b85bcaf9c0fac928b3150bb338de41c9185ce1f06e2a4d998ebbf`. No raw window titles or process metadata were recorded. This verifies window enumeration, not full mouse/keyboard control or professional-application workflows.
- Data-only uninstall reproduced refusal of the canonical renamed checkout. It now recognizes and preserves both canonical and compatible earlier checkout layouts, retaining the existing ownership/location guards. Native cleanup/branding batch: 105 passed, 18 host skips. Additional uninstall boundary/data siblings: 33 passed, two skips. The skin greeting matches OCADE's product identity; greeting/skin siblings: 21 passed. Fixed remaining state-migration anchor and fixture collisions without dropping foreign-launcher preservation assertions.
- Deterministic prompt rendering now pins only presentation filters and leaves native Python imports on the real host. Re-rendered the nine surfaces, restored the real external model ID and refreshed metadata. Native prompt-surface contracts: four passed, one Linux-only skip. Scoped provider-origin/adapter siblings: 111 passed, one skip. Electron TypeScript verification exited zero. Current code-health scan: 184 files, zero blocking findings and zero advisory findings; its explained fail-closed logging exception remains visible.
- Regenerated plugin API, gateway command parity and handler ledger from their owners. Corrected generator branding so regeneration retains OCADE. Three independent generated-contract checks passed. No API route or published import was removed by this refresh.
- Cloud run 47536785133 at the earlier checkpoint completed with nine failed jobs, so it is not a passing release aggregate. New runs at `4ad4f30195f8e7b481eebc2fa7c66eca0635f639` are active or queued. Nix run 47561910389 independently passed the pnpm dependency-store hash job (145804931982) with the new patch inputs; no fabricated hash was substituted. The full Nix build and fresh complete CI remain pending. OSV run 47561910706 remains failed; the known inactive locked chrono maintenance finding has no upstream patched release and has not been waived.
- Main branch protection was re-read: administrator enforcement and strict required checks remain enabled; force pushes and branch deletion remain prohibited. Required checks are retained. Full-history and staged secret scans remain part of publication. The primary proprietary license still excludes inherited components; the native installer's mandatory original BSD notice is retained under patches/node-pre-gyp.NOTICE.

Internal remaining work: exhaustive disposition of 1,818 CodeQL candidates, remaining implementation/test failures, dependency maintenance/applicability review, complete native and live-feature acceptance, documentation-route/publication completion and final-main verification. Default main still has two Dependabot alerts; branch fixes do not close those alerts until reviewed changes reach main and are analyzed. Do not infer zero vulnerabilities from scoped passing tests.

External constraints: release-upload credentials blocked by the connector's token-management permissions, signing/Store credentials, production model/integration credentials, unavailable professional applications/hardware and supported interactive OS sessions. The dedicated release endpoint has active HTTPS but its bucket remains empty. No release publication or launch approval is claimed. Scheduling/queued cloud jobs and the deadline do not convert unfinished internal work into an external blocker.

## Fresh dependency findings before deadline — 2026-12-06

OSV run 47562367403 on pushed checkpoint `23c2466cc1f900a4b03c86fdcfe9465aed7e000a` reports **32 advisories across three packages: six medium, 25 low and one unknown**. Its 31 fixable findings concern filelock 4.2.6 (30 advisory IDs; most name 4.3.0 as the fix) and glob 7.2.3 (one ID); chrono 0.4.45 remains the unmaintained/no-patched-release finding. Earlier scoped zero/chrono-only results are historical and do not establish current dependency safety.

Filelock requires a PM-owned lock update, release-age eligibility review and compatibility/security verification. Glob requires compatible remediation or a precise evidence-supported applicability disposition. No advisory is waived and no untested last-minute dependency update is presented as a fix. These are unfinished internal requirements. The required OSV gate remains failed; CodeQL review and full CI remain incomplete. This lockfile scan's absence of critical/high entries does not establish absence of critical/high source-code findings.

### Current verification limits

- Local credential-free public HTTP probes return unavailable for all six endpoints; no public HTTP
  pass is claimed. The hosted smoke workflow is intended to provide independent network evidence.
- A broader lint invocation found 66 E2E fixture errors. Formatting/import fixes remove 46; Page
  annotations now use normal type imports and the Playwright callback uses a non-React name.
  The E2E-only empty-pattern rule permits destructured function parameters because Playwright
  inspects them to request no fixtures; empty variable patterns remain errors. E2E is now included
  in the ordinary Desktop lint gate. Complete E2E lint and typechecking pass.
- The latest group run passes unavailable-lender refusal and real mock-provider peer completion after
  Desktop exit/reopen. Five real-provider cases retain their existing missing-key skips. The approval
  journey initially failed on stale accessible names and the superseded room protocol. Its repaired
  live rerun passes with the actual task-fenced gateway approval protocol. Provider-owner setup also
  passes both A → B → A cycles, including independent configuration-file and RPC receipts.

- The latest 55-file root JavaScript run passes 326 tests with one host skip and fails two tests.
  One assertion still expected the old mock key name; the other hit a two-second cold-server startup
  limit under native-build load. The mock readiness witness remains mandatory, now bounded at ten
  seconds inside the existing twenty-second wrapper limit. All three affected files then pass all
  36 contracts, including actual Python provider resolution and public endpoint checks. Full hosted
  acceptance still requires a fresh run. The live group approval rerun now passes: the exact command
  is visible, no approval precedes consent, one fenced groups.approve is sent and a reply lands in
  the room. The older approval.respond expectation described the superseded room protocol.

- Provider-owner fixture teardown now uses the existing scoped gateway reaper for both actual
  homes and preserves the run ownership marker in its allowlist. Failed old runs left detached
  gateways/session buses; only the positively identified test-owned orphans were stopped. Production
  gateway lifetime is unchanged. The configuration witness now uses the shipped ruamel.yaml parser
  instead of an undeclared PyYAML import. The fresh owner-isolation journey passes and exits cleanly,
  including its reaper; no manual orphan cleanup is needed for this corrected run.

### Public delivery and native-keychain continuation

- Hosted public endpoint run 47747626173 independently verifies the live landing page (200),
  HTTPS redirect (301), canonical www redirect (308), deployed OAuth metadata identity/nosniff
  (200) and production Supabase API-key boundary (401). It fails the device probe (426): the
  probe omitted the current protocol header. Production correctly requires protocol 1 and a fresh
  timestamp before authentication. The corrected probe supplies both, keeps signatures absent and
  still requires 401. Its new request-contract assertion is proven red before the correction and all
  three focused contracts then pass. The first hosted run remains failed; the corrected hosted receipt
  is pending. No production security check was weakened.
- Added native OS-keychain verification using the actual identity module, independent signature
  verification, persistence across fresh Electron processes, file permissions and local revocation.
  Six standard hosted targets are configured; no target is counted as passing yet. Fixture bundle,
  Electron typechecking, lint and 11 workflow contracts pass locally. No native keychain is claimed
  verified by the earlier mock cipher tests. The local host has no GNOME keyring or sudo.

### Recovered customer website source

- Located the existing owned OCADE site source through the connected Lovable read APIs, pinned
  to commit e53725a25a48508b990135b93c0a6bfa555bb87e (project 3fe938df-e664-403c-b25c-dabeeb0f8858).
  Its configuration references ocade-web and production Supabase sazhgaisyhkdbrooycdv; the staging
  project reference is absent. No remote edit, agent delegation or deployment was requested.
- Complete tree inventory: 992 files. Private text-source recovery is in progress under
  /workspace/ocade-frontend-recovered, with per-file hashes in the private evidence directory.
  22 binary/archive assets are excluded from this text pass. The first source checkpoint passes
  the secrets scan. This is related editable customer-site source, not an assertion that every byte
  matches the deployed bundle; the intelligence handler differs from the recovered live version.
- Source AGENTS references a missing PLAN.md and an older documentation-only mission. The latest
  owner instruction authorizes implementation; no permission pause is inferred from that old scope.
  Source contracts and licensing still require review before importing code into the public repository.
- Fresh ee4baaea CI finds a real macOS STOP failure: the exact process-identity guard refuses a
  mismatched fingerprint for an owned live child. The guard is unchanged. Added failure-only
  numeric diagnostics and a focused real macOS STOP step to the native keychain workflow; root
  cause and native rerun remain pending. The Linux Desktop E2E job also times out again.

### 2026-12-07 continuation (evidence)

- CodeQL (87752879: 13 high/4 medium) production-code findings fixed: tainted format strings in gateway/profile/boot logging, Companion identity read via one descriptor (symlink/inode checked, errors mapped to CompanionError), URL-anchor test, descriptor-based test fixtures. Local: Companion/gateway/boot UI tests, tests-js (account-portal, product-builders) pass; electron/tests-js typecheck, eslint and health check pass. CodeQL re-run pending.
- Production Supabase: additive `ocade_owner_staff_limits` (recorded 20261207182336) with rolled-back SQL test `supabase/tests/owner_staff_limits.sql` passing and zero residue. Account portal gained an owner-only staff limits editor (not deployed).
- Deploy workflow `deploy-account-portal.yml` + `wrangler.jsonc` committed, never run (Cloudflare secrets unconfirmed; skips with warning). No R2, no Lovable.
- chrono RUSTSEC-2026-0543: uncompiled optional lockfile dependency, informational, unpatched; no ignore added.
- Unresolved: nix pnpm-deps-hash, complete required CI on new tip, Windows ARM keychain, signing, Google/email signup, BYOK valid-key, Companion command path (still refuses all commands).

- Companion: opt-in Windows startup (consent dialog, off by default, removed on Disconnect). Tray controls audited. Not pushed until in-flight CI on d2354018 settles.
- nix/pnpm-deps-hash: Nix is present but flake inputs 403 through this session's GitHub scope; owner/CI must run `nix run .#update-pnpm-lockfile`. Windows-ARM keychain: job log unreadable here; not diagnosed.
- E2E lanes skip by applicability on this PR; a stable-release-candidate dispatch is needed to force them. Skipped is not PASS.

- Account portal: 'Your computers' list + revoke (production RPCs recorded as 20261207191706, rolled-back SQL test passing); provider-keys body read bounded to 2048 bytes with test. Not deployed.

- Portal render module + jsdom tests (12 passing), Help section, staff editor extraction. UI shard 3/8 regression (gateway.test.ts) fixed locally.
