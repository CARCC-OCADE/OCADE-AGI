# Production execution progress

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

## 2026-12-15: ocade.in web app redesign (PR CARCC-OCADE/OCADE-AGI#33)

- Done: `/app` rewrite (shell, sidebar, three per-account histories, message controls, composer, Control, Library, Files, Projects, Memory, Devices, Apps, 23 Settings sections). Evidence: `launch/app/app.spec.js` passes 16/16 locally (desktop and mobile Chromium, mocked Supabase). `npm test` passes 16/16.
- Done: Worker hardening (staff cookie stripped before proxying, model range capped at one chunk, nosniff, Referrer-Policy, Jarvis renamed to OCADE Control in proxied pages). Covered by `launch/portal.test.mjs`.
- Done in source, not live: hardening of the `ocade-app` function and migration `20261215090000_ocade_app_hardening.sql`. Both were validated against a disposable Postgres 16. Neither is applied to production yet.
- Updated: cloud specs in `launch/cloud/`. They run against the live site and can only pass after deployment.
- Open: landing-page performance, CI fixes, merge, Worker and function deploy, and live verification.
- Deferred, low severity: hash-pinning the jsDelivr WASM engine, an HttpOnly HMAC staff cookie (needs a new secret), and a CSP for the docs pages.

## 2026-12-15: ocade.in upgrade, branch `claude/lucid-allen-mj70f0`

- Done: browser Connect pairing (`ocade://connect` link, `link-*` routes, migration `20261216090000_ocade_app_connect.sql`), Companion tray autostart and single instance, Android Connect intent. A browser cannot install or start an app silently; the closest flow is one click plus one OS "open app" confirmation.
- Done: PC control through Windows UI Automation (`screen.py`, `read_screen`, `click`, `focus_window`, `open_folder`), focus verification after typing; Android control over adb; team mode (leader, workers, advisor, monitor, coloured cursors, shared input lock); floating bubble mini composer that pauses agents while the person types.
- Done: web app single live status line, model picker, Thunder blue glass skin with theme toggle, boot splash, chat and account memory, account deletion (`delete-account` removes auth user and cascaded rows), MCP connectors page; landing page fonts and handwritten motion; `/terms` and `/privacy` documents.
- Evidence: Companion pytest 24 passed, ruff clean; `npm test` 17 passed; Playwright app and story specs (desktop and mobile Chromium) all passed locally; edge function `deno check` passes.
- Not live: the edge function, migration and Worker are not deployed (deployment is not authorized). Cloud specs run against production and cannot exercise the new routes until deployment. The Android app was not compiled locally (no Android SDK).

## 2026-12-16: design tokens, UX laws, landing motion

- Done: `launch/DESIGN.md` lists the tokens (black/white surfaces, `#2c67c5` action blue) and the 36 UX laws as site rules. The web app uses them: flat surfaces, pill buttons, 40px rows (44px on touch), sidebar groups, visible settings switches.
- Done: landing keeps its colour palette (owner request, 2026-12-16). Lenis removed: native scroll, header frosts when scrolled, pin lengths shortened (page 13800px to 11760px). Text reveals per word and paragraph; hero letters drift from the pointer and spring back; glass cards tilt toward the pointer.
- Evidence: Playwright app and story specs 32 passed; `portal.test.mjs` 17 passed. Headless scroll (SwiftShader): median frame 50ms before, 16.7ms after. p95 stays near 66ms in software rendering; hiding the WebGL canvas drops it to 33ms, so the remaining cost is software WebGL, not page code.
- Done: text cursor black in light mode, blue in dark (Settings choice: blue or white), 5% focus glow; app top bar frosts when a view scrolls; portal and legal pages on the shared tokens. Evidence: Playwright app and story specs 34 passed; `portal.test.mjs` 17 passed. Merged to `main` (4c400b01). Worker deploy is waiting for owner approval.

## 2026-12-16: Swarm mode, fast control, muscle memory, receipts, recipes

- Done: Swarm mode. A Supervisor splits a goal into up to ten parts that name the files, apps and windows they use; an Advisor orders parts sharing a resource through per-resource locks (sorted, so no deadlock) and rescues failed parts; a Monitor checks the result. Screen parts share the one mouse and keyboard; each of the 13 agents has its own colour in the bubble and a lane in the web app.
- Done: fast control. `invoke` acts on a control by name through UI Automation patterns, no mouse; `video_edit` runs FFmpeg (trim, concat, speed, mute, audio, resize, subtitles, thumbnail). The planner is told to prefer file and app tools, then invoke, then shortcuts, clicks and screenshots.
- Done: muscle memory (replay-safe routines repeat with no model call; a failed replay is forgotten and the planner continues), proof receipts (`receipts/<task>.json` with steps, timings and SHA-256 fingerprints), Recipes page (nine built-ins, best-match search, own recipes, ratings, share links).
- Evidence: Companion pytest 38 passed (real FFmpeg encodes included), ruff clean; edge function `deno check` passes; Playwright app and story specs 40 passed; `portal.test.mjs` 17 passed (its landing disclaimer check now matches the new AGI, ASI and AGSI notice).
- Blocked: deploying the `ocade-app` edge function was refused by the session's auto-mode guard. Until it is deployed, the live planner does not offer `invoke` or `video_edit` and splits into at most five parts without resource names; the Companion still runs those plans.

## 2026-12-16: background-only Swarm, animated agent cursors, browser and Office tools

- Done: Swarm agents no longer use the person's mouse or keyboard (`click`, `scroll`, `type_text`, `press_keys` are refused for them unless `settings.json` sets `swarm_real_mouse`). They work through `invoke` (UI Automation, now with a BM_CLICK / WM_SETTEXT window-message fallback), `browser` (headless Chromium-family browser over the DevTools protocol, one tab per agent), `office` (Excel and Word through COM in a hidden DispatchEx instance; Excel cells through openpyxl without Office) and file tools.
- Done: animated cursors. `screen.invoke` records the target control's centre; each agent's mark in `swarm.json` carries it; `cursors.py` eases each agent's cursor there (ease-out cubic, 0.18-0.6 s) and ripples a ring in its colour on landing; the bubble draws one click-through window per agent at about 60 fps. The web app shows the same: a stage per live Swarm task where each agent's coloured cursor glides (Web Animations, ease-out) to its next step and ripples; reduced motion keeps them still.
- Done: planner tool declarations for `browser` and `office`; the Supervisor keeps Swarm parts off the real mouse.
- Evidence: Companion pytest 53 passed (real headless Chromium drives a local page: fill, click, read, back, one tab per agent); ruff clean; `deno check` passes; Playwright app and story 44 passed; portal tests 17 passed. Cloud CI gains an overlay check (four cursors drawn, one glides through many positions) and the browser tests on Windows, Windows ARM, macOS and Ubuntu.
- Not verified: the Office COM path (no Microsoft Office here or on CI runners); the window-message fallback against a real Win32 app; the overlay's look on a real desktop (CI checks it runs and moves).
- Done: the `ocade-app` edge function was deployed with owner approval (version 18); it answers 404 for unknown routes and 401 for device routes without a token.
- Cloud CI at f8f2d3c2: the background-tools tests and the cursor overlay check passed on Windows 2025, Windows 11 ARM, macOS 15 and Ubuntu 24.04 (overlay sample on macOS: x 166, 252, 406, 527, 602, 643, 663 ... 666, an eased glide). The Gemini-planned tasks in the same workflow fail with `429 daily_limit` from `ocade-app`: the CI identity used up its daily task quota after today's many runs. Not a code fault; it clears when the quota resets.

## 2026-12-16: pop-ups, Blender and Shotcut, site speed, temporary chat, canvas, web search, Live

- Done: pop-ups never block an agent. One classifier (`popups.choose`) clears nuisance pop-ups (updates, tips, sign-in nags, cookie banners, surveys) by their most declining button and never presses a real decision (save or discard, delete, allow, pay); those are described to the planner. Desktop dialogs are found with UI Automation after every window-changing action; the background browser answers alert/confirm/prompt dialogs and clears consent overlays.
- Done: `render` tool. Blender runs a Python script the agent wrote, with no window; Shotcut's engine (`melt`) renders an MLT project the agent wrote. Nothing is pre-written in the repository: the planner is told how to write both. `ci --swarm GOAL_FILE` sends a Swarm task from CI; the Companion cloud workflow gains a car-advert Swarm run (Ubuntu, Blender and melt installed, the goal text only).
- Done: site speed. `/app.js`, `/app.css` and landing assets are linked by content hash and cached for a year (immutable); app.css is minified; the offline engine (wllama, ~100 KB) loads only when offline chat starts. The app script went from 132 KB to 85 KB compressed.
- Done: researched Claude, ChatGPT and Grok (incognito/temporary/private chats, artifacts/canvas, web search/DeepSearch, projects, memory, voice). Built the gaps: temporary chat (never saved, no memory), a sandboxed canvas for HTML/SVG answers (Preview/Code, live edit, download; `/canvas` has no origin and no network), and web search with cited sources (Google Search grounding in `ocade-app`).
- Done: Live, OCADE's own tab: every running task on every device with its Swarm cursors, device status, today's results, Stop / Take over / Run again / Save as recipe; it redraws as agents report.
- Fixed from the whole-site cloud run: production-only tests matched shipped changes (Terms page, sign-in links, desktop redirect); the offline-model prompt no longer opens over another dialog (it stacked over the pairing dialog, so Escape closed the wrong one); on phones the sidebar menu and chat list share one scroll, so chats are never squeezed out; the audit now waits for each view instead of racing it and covers Live and Recipes.
- Evidence: Companion pytest 72 passed (real Blender and melt renders, real Chromium pop-ups); ruff clean; deno check passes; local Playwright app and story suite green; production Playwright (story, app) green after the test updates; portal tests 19 passed.
- Not verified: the Office COM and desktop pop-up paths against real Windows apps (fakes only here); the car advert end to end (needs the new planner deployed and the CI task quota to roll over).
- Blocked: the `ocade-app` edge function changes (render tool, team flag for CI, web search) need an owner-approved deploy. The CI account's 120-tasks-a-day quota is used up until it rolls over.
- Cloud audit (ocade-site-audit on GitHub, desktop and phone Chrome, signed in against https://ocade.in) found and drove these fixes: a scripted `ocade://` hand-off (location.href or a hidden frame) left Chrome waiting so later in-app links stopped working, so Connect a device now offers an Open OCADE Companion button instead; Escape always closes the topmost dialog; tapping the current page in the phone drawer closes it; every app form field has a name. Final run 49767427781 on main at 10de9d2e: all 8 audit tests passed.

## 2026-12-16: Swarm as a parallel team inside the app, agents bar, voice conversation

- Done: each Swarm cursor belongs to the app window its agent works in and is drawn only while that window is the one on top at that spot (Windows: top-level window at the point, skipping click-through windows; X11: stacking order), so cursors never show over another app, a meeting, the login page or the landing page. Agents working in files or hidden apps draw no cursor. On X11 each cursor window is cut to its arrow and label with the SHAPE extension, so there is no box.
- Done: live workbooks. `office open` shows a workbook in LibreOffice Calc; agents then write through LibreOffice's API and each cursor lands on the exact cell it filled (LibreOffice accessibility). Several agents fill one workbook at once (per-file lock and merge); a `format` action styles ranges; workbooks and spreadsheet apps are shared between parts instead of taken in turns. Cursor labels say what each agent does ("Worker 3 · filling C7").
- Done: the Advisor checks each part as it finishes and takes over a failed part at once while the others keep working; workers report Done, which drives progress.
- Done: Live tab removed. A floating, minimisable agents bar on every page shows how many agents are working, parts done out of the split, a progress bar, each agent's colour, Open task and Stop task (confirmed). The Control task stage is a small sheet: cell steps land on their cell, other work stays in the agent's lane. Finished tasks offer Save as recipe.
- Done: voice conversation (hands-free: listen, answer aloud, listen again) in online chat.
- Evidence: real run on LibreOffice in this container, recorded: eight agents, 40 of 40 API calls succeeded (names, phones and salaries for 8 people in parallel, header styling, banding, number format, Advisor and Monitor checks); cursors on the real cells, hidden while a meeting window covered the sheet. Companion pytest 75 passed; Playwright and portal suites green.
- Remaining gaps against ChatGPT, Claude and Grok: image generation, scheduled tasks, shareable chat links, deep-research reports, code execution in chat. Ahead of them: parallel Swarm agents with their own cursors inside real apps, background API control with pop-up handling, live workbooks, proof receipts, muscle memory, offline chat.
- Done: planner deployed (ocade-app version 20) with the new office actions and split-by-column guidance.

## Control plane, owner dashboard, any-model providers, safe attachments (2026-12-16)

Done on `claude/lucid-allen-mj70f0` (local tests green; production needs the migration, then the edge function, then the Worker):
- Migration `20261217090000_ocade_app_control_plane.sql`: plans, 6 h 28 min usage windows (free 28 chats / 10 tasks,
  Pro 100 / 100, owner-editable), settings (flags, models, limits, terms) live over Realtime, notices, shares, payments
  ledger, encrypted provider keys, append-only audit, task meter trigger, form answers, steering. Tested on Postgres 16.
- ocade-app: provider layer (Gemini, OpenAI-compatible, Anthropic) with rotation over BYOK, dashboard and env keys;
  PDF/image attachments checked by bytes; enhance, share/shared, byok-*, admin, ask/answers routes; rewritten
  autonomous control prompt with plan, run_command, mcp, ask_person tools. Deno tests: 6 passed.
- Companion: 4 parallel task slots, run_command, local stdio MCP, plan/ask_person, status window, Windows profile-lock fix.
  pytest: 82 passed; ruff clean.
- Web: usage %, magic pen, intake.js, terms + tour, #/admin dashboard, flags/models live, release auto-update, bell,
  share links (/s/:id), BYOK page, form panel, steering, bulk chat manager, female voice, MCP catalogue, aurora landing.
  Playwright app+story: 73 passed, 1 skipped; portal 19 passed.

Deployed (owner approved): migration `ocade_app_control_plane` applied; ocade-app version 21 (smoke: unknown 404,
enhance/byok 401 signed out, admin 404 for non-staff, poll 401); Worker at 9dadacf1 (release.txt matches). Production
Playwright live suite: 8 passed. Anonymous REST: settings readable; keys, audit, payments, accounts and meter RPC refused.

Blocked / not verified:
- Cloud Companion E2E: 429 daily_limit (CI task quota spent); Windows ARM browser flake fixed, re-run pending.
- Android emulator: no /dev/kvm in this container; tested with Playwright Pixel 7 and Galaxy S9+ device emulation instead.
- No payment provider: payments are recorded manually; real card refunds need Stripe keys.
- A leaked third-party system prompt was not copied; OCADE's prompts are original.

## Studios, languages, permission modes, disarmed uploads (2026-12-16, evening)

Built and tested locally (Playwright desktop and phone, mock backend; companion pytest; Deno tests):
- Landing: animated "We are creating an inventor" headline, click rings; agent-style arrow cursor on the site and app.
- Glass themes (frost, sky blue, aurora, dusk); Control view without the stage box or Take over; Memory under Settings.
- Sidebar Owner dashboard and Staff links for staff only; dashboard sort, CSV export (formula-safe), live overview.
- Attachments disarmed instead of refused: PDF scripts and auto-actions neutralised in browser and server, macros dropped,
  programs kept unopened.
- Slash commands, context ring and /compact, long paste as a file, tone of voice, password sign-in.
- 33 interface languages with RTL (on-device Translator API, else new `translate` route, cached).
- Control: permission modes, @ app scope from the Companion's open windows, Swarm spends 4 units; shared team goal.
- Keys: several own keys with labels and expiry; site key expiry; 429 cool-down rotation.
- Answers as Markdown, Word, PDF; "Do this on my computer"; floating, pop-out form window with voice answers.
- Studios (Beta): MADEE coding workspace, Image Studio, Business (audit desk, pdf-lib tools), Study notebook,
  Content video editor. Voice barge-in, read every answer aloud.

Needs approval to go live: migration `20261218090000_ocade_app_task_modes.sql` and the `ocade-app` Edge Function
(translate route, permission and scope rules, multiple keys, PDF disarm, CAD and PC-fix guidance). The web app works
before they deploy (it falls back where a column or route is missing): translation stays English, @ lists no apps,
and a task sent with Ask first or an @ scope is refused until the migration adds those columns.
Deployed 2026-12-16: main d24c988f; Worker release d24c988f live (landing, app, /app-pdf.js 200); production live suite
8 of 8. Local: web 107 passed, 1 skipped; Android emulation 102 passed; portal 19; companion 84; Deno 7.
Deployed 2026-12-17: migration `ocade_app_task_modes` applied (tasks.permission and scope, devices.apps, key expiry and
cool-down, swarm_cost 4, 3-unit meter not callable by browsers); Edge Function `ocade-app` v22 (translate route,
permission and scope rules, several own keys, PDF disarm, CAD and PC-fix guidance, swarm_disabled answers 429).
Smoke: new routes 401 signed out, unknown 404.
Deployed 2026-12-17: Edge Function `ocade-app` v23, refused (401/403) provider keys rest an hour. Cloud E2E blocker:
one Gemini env key refused by Google (403) since 2026-12-16 21:00 UTC and the other at quota (429); needs a new key.
Windows-on-ARM cursor glide check fails (cursor stays at x 0), as on earlier runs; cause not found.

## 2026-12-17 — MADEE IDE, Photoshop-style Image Studio, Office suite, Hindi

Research (Cursor 3 agents window and design mode, Windsurf Cascade previews/memories/workflows, Codex app worktrees,
review and terminal tabs, Claude Code plan/todo/slash/rules) drove the MADEE feature list.
- MADEE: CodeMirror 6 (lazy /app-code.js), menus, palette, quick open, symbols, tabs and split, explorer with folders
  and drag and drop, find/replace in files, Problems from the parser, AI panel (Agent/Team/Plan/Ask, model pick,
  @file/@selection/@problems/@terminal/@web, images, slash commands incl. /init, background agents, diff review,
  checkpoints, plan-then-build, agent shell blocks, lint loop), inline edit Ctrl+K, F2 rename, F9 logpoints, source
  control with branches and GitHub import/push/PR, terminal tabs (sandbox shell, PowerShell/CMD/bash on a paired
  computer through the Companion: task scope `terminal:SHELL`, run without a model), preview with device sizes,
  pop-out, console, inspector with DOM path, three.js served offline via import map, templates, Simple mode,
  full screen. 26 Playwright tests.
- CSP: CodeMirror's injected styles were blocked; app style-src now allows inline styles (no script; images and fonts
  stay same-origin). Canvas frame script-src allows blob: (import-mapped libraries).
- Image Studio rebuilt as a raster editor (layers, 16 blend modes, masks, 26 tools, adjustments, filters, history,
  AI tool scripts, photo layers via a new edge `image` route — not deployed, needs approval).
- Hindi ships with the app (lang/hi.js); on-device translator downloads in the background instead of blocking.
- Seven more glass themes. Console-error sweep test over every page.
Not built in MADEE (browser limits): step debugger with breakpoints, LSP references, extension marketplace.
- MADEE redesigned in the Cursor/Windsurf style (title bar with command center, icon activity bar, welcome page,
  composer with mode/model pills, review bar, inline Ctrl+K bar, full screen by default on desktop).
- Image Studio P9: groups, adjustment layers, transform handles, liquify, rulers/guides, channels, quick mask,
  brush presets, patterns, Levels histogram, pinch zoom.
- Office B5: charts/conditional formats/filters/notes/sparklines/protection in .xlsx, PivotTable, goal seek, data
  tables; Docs real pages, page numbers, columns, watermark, mail merge, citations; Slides animations, master,
  rehearsed timings, .pptx theme and placeholders.
- Hindi covers MADEE, Image Studio and Office; "Label (shortcut)" reuses the label's translation.
- Worker deployed at 91c8773c (release.txt matches). Cloud E2E run 50060890754 started at that SHA.
- Cloud E2E run 50069363703 at 0e3b3534: computer, android, and all seven web jobs (Ubuntu, Windows, macOS
  Chromium/WebKit, Android and iPhone emulation) passed. iPhone simulator job failed ("Unable to interact with
  Settings app"), as in the three runs before this work. Companion cloud E2E: Ubuntu passed; Windows "planning
  failed: unavailable" (provider key) and Windows-on-ARM cursor glide still fail. Main fast-forwarded to 0e3b3534;
  Worker release 0e3b3534. Not deployed (needs approval): edge `image` route for Image Studio photo layers.
- Cloud fixes: device list cleanup waits for the list (stale runners had piled up to 223), bulk "Remove N
  disconnected" in chunks of 40, offline strip above the chat scroller on WebKit phones, resume check tolerates a
  download that finished in the background.
- Deployed 2026-12-17: Edge Function `ocade-app` v24 (Image Studio `image` route); deployed files match the repo; smoke: image/chat/translate 401 signed out, unknown 404.

## 2026-12-17: remaining gaps closed
- MADEE: step debugger (record-and-replay with breakpoints, step over/into/out/back, variables, watch, call stack, timeline); extension marketplace with 17 working built-in extensions.
- Image Studio: Channels panel with single-channel painting and adjustments; guides drag, delete and set position one at a time, with undo.
- Office: sparklines, conditional formats, validation, charts and filters follow row/column inserts and deletes; Docs splits long paragraphs, tall tables (header repeated) and tall pictures across pages; .pptx gradient and picture fills plus entrance, emphasis, exit and motion-path animations import, play and export.
- Hindi dictionary: 167 new strings (903 total).
- Tests (Chromium desktop + mobile): studio, business, madee 107 passed, 2 skipped; the 1 failure, a Sheets copy-paste test, passed on rerun 4 of 4. Language and sweep checks passed (6).
- main at a7afcb6d; Worker release a7afcb6d live.
- Cloud blockers unchanged and parked by the owner: AI provider key, iPhone simulator job, Windows ARM cursor glide.

## 2026-12-17 (later): parity round, built inline
- Image Studio: filter gallery (Blur, Sharpen, Distort, Noise, Pixelate, Render, Stylize, Other), 9 more adjustments, 11 pixel-maths blend modes, Sponge, Color Replacement, Background and Magic Eraser, Red Eye, Ruler, Pen with Paths menu, Perspective/Distort/Warp, layered PSD export and open, clipping masks, Grow/Similar/Border/Smooth, saved selections, Actions record and play, Trim, arbitrary rotation, Auto Contrast, Grayscale and Indexed modes, inner shadow/inner glow/bevel/colour and gradient overlay/fill opacity styles, Generative Fill and Generative Expand.
- Sheets: about 150 more functions incl. LAMBDA/MAP/REDUCE/SCAN/BYROW/BYCOL/MAKEARRAY, dynamic array stacking, regex, statistics, engineering and finance; auditing, Evaluate formula, Watch window, names from selection, Flash Fill, outline groups, Subtotal, Consolidate, Scenario manager, Solver, Forecast sheet, comment threads, hidden sheets, Page Layout tab.
- Docs: shapes, charts, text boxes, WordArt, drop caps, equations, section breaks, line numbers, hyphenation, picture wrapping, captions, table of figures, cross-references, index, compare documents, readability, restricted editing.
- Slides: WordArt, equations, icons, diagrams, slide comments, slide sorter, outline view, sections, custom shows, looping.
- MADEE: go to definition and references, local history, compare, tasks, test runner, @codebase and @git, /help /compact /cost /model /memory /resume /undo /todos /agents /permissions, custom commands.
- Hindi: 1121 strings. Local suite (Chromium desktop and mobile): 225 passed, 3 skipped; the 2 failures were timing flakes (one test fixed, the other passed on rerun).
- Cloud run 50148203164 at 928fa6ba: 2 of 7 web jobs passed. The rest failed on the AI provider being unavailable (chat reply and Companion planning) and the new stress test (Studio not visible within 5 s on a cold sign-in, fixed in c208a7c9).
- Not built: MCP server connections from the browser (the app's network policy blocks arbitrary hosts), agent hooks, minimap/breadcrumbs; Studio smart objects, puppet warp, 16-bit; Sheets pivot charts and slicers.
- Cloud run 50182529360 at 0f52bcb7 (the Worker serves this version, as the run requires): the stress test passed on Linux, Windows and macOS (Chrome and Safari engines). Up to 120 parallel requests had a slowest 5% at 152 to 283 ms. 60 full-picture steps on a 2048 × 2048 picture took 1.6 to 3.3 s, using up to 148 MB of memory. The Android-browser and iPhone-browser offline jobs passed.
- The jobs that still fail all need an AI answer: the site chat reply, Companion planning on the computer and iPhone jobs, and the Android phone task. Server logs show the Gemini keys answering 429 (quota) and 403 (rejected). main is not merged because the run did not fully pass.

## 2026-12-23: Nous Portal and Hermes removed; new landing page
- Removed: the Nous provider, sign-in, billing, free tier, credits, hosted connectors, hosted cron and their UI, tests and docs. Every interface keeps its layout and colours; only Hermes/Nous parts went.
- Terminal banner, staff glyph, Telegram setup picture and 24 documentation pictures no longer show the old name.
- Landing page: 3D world behind every chapter, moving shapes, warp on fast scroll, auto-scroll, light mode for computers without a graphics card. `npm test` 25/25; investor spec 11 passed (Chromium desktop and mobile).
- Local Python run in parts: the remaining failures need ssh, docker or IPv6 (absent here), fail on main too (extra-headers model probe), or come from code this branch does not change (`ocade-legacy` entrypoint matrix, command sites in `apps/companion`).
- Tried live on the cloud computer with a local fake model: all 69 CLI commands' help, chat with a tool call, the 19 dashboard pages, and terminal chat inside the dashboard.
- Known slow spot, unchanged from main: the dashboard Plugins page draws all 2,846 catalog entries at once.
- Web app (`launch/app`) restored to the deployed version, commit `928fa6ba`: the built HTML, CSS and JS match ocade.in/app byte for byte. The undeployed redesign from PR #42 (Explore page, + menu, new logo) is gone from the app.
- `legal/` removed at the owner's request. It held the upstream MIT notice; the agent core, CLI, gateway, dashboard and desktop app still come from that code, and MIT asks for the notice in copies. Restore with `git checkout 042fca89 -- legal pyproject.toml`.
- Kept, with reasons: `misaki` (speech package), the docs search index name, the vendored conformance fixtures (checksummed), copyright lines and licenses of bundled third-party code, and `plugin-catalog/` (needs its own PR).

## 2026-12-23 (later): plugins, OCADE scene, phones
- Web app plugins: 29 services in Apps and connectors, sign-in with OAuth 2.1 (discovery, dynamic registration, PKCE, sealed tokens, refresh, revoke), a permission card before a plugin changes anything, custom servers and `ocade-plugin.json` import. OCADE Toolkit is OCADE's own MCP server at `/mcp`; an example is in `launch/plugins/example`.
- Sign-in discovery was checked against the live services. No real account was connected: that needs the deployed function. GitHub, Asana, HubSpot and Box need an OAuth app registered by the owner (`OCADE_OAUTH_CLIENTS`); until then they take an access key.
- Before release: apply `supabase/migrations/20261223090000_ocade_app_plugins.sql`, deploy the `ocade-app` function, then the Worker.
- Landing page: the OCADE word, wireframe and code scene (`story/signal.js`) after the hero and between chapters. Lighthouse mobile performance 100 in one local run.
- Plugin catalog: 1,923 of 2,847 entries that point to or name Hermes or Nous are deleted, 924 remain. This includes the sources of Feishu, WeChat, QQ, DingTalk, WeCom, Honcho and Mem0, so `ocade plugins install` no longer finds those.
- Phones and tablets: touch targets, wrapping toolbars and safe areas for every app page (`app.css`, small-screen and touch queries only), checked by `app/mobile.spec.js` at 360 px.
- Local evidence on Chromium: app specs 234 passed, 4 skipped (desktop and phone); landing specs 12 passed, 2 skipped; `npm test` 37/37; code health clean.
