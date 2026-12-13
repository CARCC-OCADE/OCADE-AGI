# OCADE production status

Updated 7 December 2026, Asia/Calcutta. **Not ready for commercial customer launch.**
There is no verified final release commit, signed Companion installer or demonstrated website-to-PC execution.

| Item | Actual status |
| --- | --- |
| Main | `9f6242b8a939002dfa8fce7856db3f0f710a5048`, independently read from origin. |
| Repair branch | `fix/production-verification`; verified code checkpoint: `bdee7e804f8cebeb8eb9e8664cc3af40fc169c8e`. Resolve the current branch tip for later work. |
| PR | [#16](https://github.com/CARCC-OCADE/OCADE-AGI/pull/16), draft and unmerged. Branch protection and security gates remain enabled. |
| Website | [ocade.in](https://ocade.in), existing Cloudflare `ocade-web` deployment. The complete customer frontend has not been rebuilt or redeployed. |
| Database/auth/storage | Production Supabase `sazhgaisyhkdbrooycdv`. Staging was not used. |
| Intelligence | Production `ocade-intelligence` version 16, JWT verification enabled; bundle `4a6a59f495b119e96a1fb209b83ad4beef6774f80e34350133ae761db47d8095`. |
| BYOK | `ocade-provider-keys` version 2, JWT plus owner/authorized-test restriction; bundle `0bee42a9a29bec58504961c11d08d3d9a66d9cda97c07743a5e6704ad2707e6b`. Internal preview, not customer acceptance. |
| Account portal | [Usage and protected key settings](https://ocade.in/account/usage), Cloudflare `ocade-account`, narrow account route only; public browser acceptance passes. |
| Companion downloads | No verified signed customer installer links. |
| Actual remote PC execution | Not demonstrated. The new Companion foundation refuses all remote commands. |

## Completion

The historical checklist has **661/663 scoped records verified; two aggregate acceptance records remain**.
These are historical test/error records, not 661 completed customer features.
The separate integration checklist now has **50 requirements: eight verified and 42 unfinished**.
This includes eight newly approved quota requirements, five with verified backend acceptance and three incomplete.
The original 42 integration requirements still have three verified and 39 unfinished. Release acceptance remains 2/12 groups.

## Verified live behavior

- Production Supabase authenticates a synthetic preconfirmed non-admin account. Genuine JWT identity,
  refresh and profile isolation pass. The real website login form sends credentials directly to Supabase.
- The actual browser customer flow signs in, submits an Online Chat prompt, receives **“I am OCADE.”**,
  reopens both persisted messages from Supabase history, signs out with HTTP 204, and remains signed out
  after reload. Private history disappears after logout. Reloading `/` opens a fresh composer; history restores a saved conversation.
- Google is configured and authorization redirects to accounts.google.com. Actual Google consent and
  customer email verification are untested. GitHub OAuth is not configured.
- The previous Gemini default returned 503/UNAVAILABLE. The existing primary credential works with
  pinned Gemini 3.5 Flash Lite. Real inference, token usage and final SSE events pass through the complete handler.
  Anonymous intelligence requests return 401 and permit replay returns 409. The server settles one charge.
- Candidate account-key routing returns 503 for an invalid stored key instead of silently spending a company key.
  After revocation, default-key inference returns 200 with the branded answer. Valid customer-key inference remains untested.
- Six public probes pass: landing, HTTPS redirect, canonical www, OAuth metadata, unsigned-device 401,
  and Supabase API-key enforcement. Hosted Deno frozen-lock checks and public smoke also pass at `139771cd`.

No credentials or sessions were sent to Cloudflare Browser Rendering. Lovable was not used after the owner prohibited it.
R2 buckets and storage were left untouched. New customer data and storage work use production Supabase.

## Approved quotas

| Rule | Free | Pro |
| --- | --- | --- |
| Monthly price | ₹0 | ₹1,888 |
| Online Chat session | 28 | Shared 88 |
| OCADE WORK session | 8 | Shared 88 |
| Weekly online quota | Shared 228 | Shared 828 |
| Offline Chat | Independent 100 | Independent unlimited |
| Session duration | 6h 28m | 6h 28m |

The live permit function derives policy from server-owned entitlement/staff state, rather than caller-supplied limits.
It serializes account reservations, separates Free session budgets, combines Pro sessions and both weekly budgets,
retains idempotency/transport fences, and independently budgets signed offline leases. Existing records were retained.

Rolled-back synthetic tests exercise 28/8, shared 88, weekly 228/828, retry/finalization, independent Offline guards,
custom staff limits and denial of staff self-escalation against the actual public permit function.
The existing owner resolves unlimited. Authorized tests use server-only app_metadata; editable user_metadata cannot grant unlimited access.
Provider quotas are not bypassed, and exact Google project quotas are not available from the model API.

`ocade_my_usage()` authenticates the caller and returns percentages, reset times and unlimited state without raw usage counts.
**The existing main customer interface still displays legacy raw-count labels and old plan allowances.**
The separate live account portal consumes the new view and passes percentage/reset-time browser acceptance. Main-app labels and navigation still require integration. Clean-device offline accounting and positive owner/staff administration journeys remain unverified.
Payment collection and subscription acceptance are not established.

## BYOK and Companion security

Customer keys use the existing encrypted Supabase Vault. Public metadata is owner-isolated and masked;
only service-role RPCs can decrypt or mutate keys. Replacement and revocation remove old encrypted secrets.
Real database encryption/isolation/replacement/revocation checks pass using rolled-back test data.
The API validates against a fixed Google endpoint, rejects unauthorized/foreign-origin requests, suppresses internal errors,
handles PostgREST's empty void responses, and never returns a full key. The live account portal exposes owner/test-only key settings. Real invalid-key refusal, input clearing, no key persistence, masked display and key revocation pass in the browser. A dedicated valid-key journey and general customer enablement remain unfinished.

Native Companion identities use P-256, OS encryption, protected files, signed/replay-fenced HTTPS exchanges,
explicit consent and visible tray controls. No runtime developer setup is claimed solved by the connection foundation.
Both Intel and ARM macOS keychain jobs pass. Windows x64 now passes restoration and revocation after graceful shutdown.
All six configured native targets pass at `1c9cd923a96a779a01d06a2c039843f5dd1f3ac1`: Windows x64/ARM64, macOS Intel/Apple Silicon and Linux x64/ARM64 (run 47879111183). The ARM diagnostic probe enumerates access rules directly as security identifiers, avoiding account-name resolution. ACL checks and the bounded writer deadline remain intact. This verifies native identity storage/restoration/signing/revocation, not full installers or PC control.
No signed installer, pairing acceptance, complete uninstall/update journey or authorized remote task execution is claimed.

## Validation and security

- All 23 repository checks pass across 625 changed measured files with zero blocking/advisory health findings. Portal types/lint/build and 12 focused portal/provider contracts pass.
- A fresh complete JavaScript rerun reports four signal-handling fixture failures; it is not accepted as green. The earlier full passing run below applies only to its earlier checkpoint.
- Full root JavaScript run: 57 files, 341 passed and one host skip, plus types and lint (zero errors/two existing warnings).
  The final void-response/preview changes separately pass 14 focused contracts, Deno checks and TypeScript checks.
- Companion connection/native-consent contracts pass five tests. Hosted native receipts are platform-specific.
- All 17 JavaScript CI legs passed at `139771cd`; final repair-tip required CI remains incomplete.
  Earlier full macOS STOP ownership failure, Linux Desktop E2E timeout and cancelled shards are not erased by focused passes.
- npm audit previously reported zero workspace advisories. The latest hosted OSV scan reports three advisories: chrono RUSTSEC-2026-0543 and two newly published serde_json findings, RUSTSEC-2026-0649/0650. Cargo now resolves serde_json 1.0.157, the scanner-reported fixed version; locked/offline metadata and repeat resolution pass. Hosted rescan 47884664268 confirms the two serde_json findings cleared and reports only chrono RUSTSEC-2026-0543. The OSV gate therefore still fails; complete native build acceptance remains pending. Chrono has no reported patched release and remains unresolved. Default main still reports five Dependabot alerts.
  Security-alert API access returns 403, so zero unresolved confirmed findings cannot be certified.
- New Supabase source scan finds no secrets. No service-role, Gemini, signing or private credentials are committed or shipped to customers.

## Recovery, source and remaining limitations

Independent catalog readback confirms 42 public tables, all 42 with RLS enabled.
All tagged synthetic test accounts are deleted, including the two latest portal fixtures. Independent readback confirms six original auth users, zero customer credential rows and zero encrypted fixture secrets. Its old auth/user and key-management requests are denied; private credential/session files are removed.
No obsolete customer schema or records were deleted. Complete database/storage restore verification is unfinished.

Private evidence includes all 144 exported deployed Worker modules and executable intelligence source backups.
These do not constitute a verified complete website/database/storage restore. The customer application's editable source
is incomplete: 500 previously recovered text files are local; do not use Lovable to obtain more. Reuse authorized Cloudflare
exports and existing OCADE code, recover/reconstruct missing source, and bring a buildable customer app into the authoritative repository.

Still unfinished: canonical engine integration, general customer BYOK/valid-key verification, main-app percentage usage integration,
full signup/Google consent, staff management acceptance, payments, signed/runnable Companion installers,
web-to-PC permissions/execution/recovery, clean Windows/macOS/Linux journeys, security disposition,
verified-main CI/merge, automatic Cloudflare deployment/rollback and complete customer launch.
Signing-secret access and security-alert permissions remain external constraints; unfinished implementation is not relabeled an external blocker.

Automatic approval review rejected a proposed temporary route that copied a company key into a test Vault record.
That approach was abandoned and never deployed. No such route is present in the production code.

## Handoff artifacts

Prior repair checkpoint is `bdee7e804f8cebeb8eb9e8664cc3af40fc169c8e`; native six-target checkpoint is `1c9cd923a96a779a01d06a2c039843f5dd1f3ac1`. Resolve the branch tip for the account-portal follow-up. The final live v16 canary returns 200 with real tokens, usage and the OCADE identity; all seven executable files match production readback exactly.
Current hosted receipts also pass Deno frozen verification, public endpoint smoke, Windows SDK, Termux and the sandbox image. Required CI and OSV remain incomplete/failed; no merge or launch is accepted.

A local handoff archive, `/workspace/ocade-evidence/OCADE_PARTIAL_SOURCE_HANDOFF.tar.gz`, contains 645 recovered frontend/export files with individual hashes. It is a partial source aid, not a full website/database backup. Fourteen raw scanner flags were reviewed as synthetic request identifiers, a browser-storage key, deterministic test data and intentionally public Supabase client keys; no scanner rule was disabled. The archive excludes private test evidence and credential/session files.

Account portal deployment: `d4d0ea41558f470c94899a5da1b91e1e`; route ID `7c1a40053bf9426d839d345903658310`. Public HTML and hashed client JS independently match the locally tested bundle. Client SHA256: `3965c33642d8cfbaf73024212abed9ff11ddddb46a82da45df0fa7c31a3c0635`. Roll back only this route to the existing root Worker routing if needed. Existing ocade-web, OAuth metadata and R2 resources were not modified.

The first complete account-portal JS run had eight failures (340 passes/one skip). The npm package guard is fixed; the four affected non-signal files pass all 36 tests with the selected OCADE Python interpreter. Signal diagnostics show expected installer exit/restoration, but the container retains an orphan sleep as a zombie under PID1 and killpg(0) still sees it. A fresh complete run uses a private child-subreaper wrapper to provide ordinary init reaping, with every assertion intact; its final receipt must be inspected. No test change or skip was committed.

Final local JS rerun completes successfully with the required Python environment and child subreaper: Test Files  58 passed (58);       Tests  348 passed | 1 skipped (349). Typechecking and lint pass (zero errors, three style warnings). All signal assertions remain intact. This closes the local container reaping diagnosis, not hosted CI or customer release acceptance. Latest implementation checkpoint is `5a7943b454f464fef15dcd3392e2b7c1acd39947`; subsequent documentation commits do not establish a final release.

## Continuation 2026-12-07 (Claude session; branch tip below)

Environment note: `/workspace` and its recovered-source/evidence files were NOT available in this session; no evidence from them is re-verified here.

Done and verified this session:
- CodeQL on `87752879`: 13 high / 4 medium. Fixed production-code findings in `904a4472` (user values moved out of console format strings in gateway/profile/boot code, Companion identity read through one descriptor with symlink/inode checks, URL-anchor test matcher, mock-provider-config existence race). Desktop UI tests (companion + gateway lifecycle + boot overlay) pass, tests-js and electron typecheck pass, eslint 0 errors, `scripts/check --only health` passes. CodeQL has NOT been re-run to green; test-fixture races were also converted to descriptor-based access in the following commit, four test-script 'network data to file' warnings remain.
- Production Supabase `sazhgaisyhkdbrooycdv`: additive migration `owner_staff_limits_listing` (`public.ocade_owner_staff_limits`, owner-only, anon denied). Rolled-back SQL test passed; zero fixture residue.
- Account portal: owner-only staff usage-limit editor (not deployed), deploy/rollback workflow and `wrangler.jsonc` (never run).

Not done / unresolved (not PASS):
- chrono RUSTSEC-2026-0543: informational/unmaintained, uncompiled lockfile-only optional dependency; no patch exists; OSV remains FAIL pending an owner decision on a scoped, justified ignore. No suppression was added.
- Required CI on the new tip is incomplete (earlier run: pnpm deps hash, nix flake check, OSV, Windows-ARM keychain, CodeQL failed; many jobs cancelled by superseding pushes). Not re-verified.
- Owner/secret-dependent: Cloudflare deploy token, signing/notarization, real Google/email signup, valid-key BYOK, payments, Dependabot/code-scanning alert APIs (403).
- Companion least-privilege enforcement, duplicate suppression/recovery, uninstall/startup consent, canonical-engine task path, customer frontend source recovery, backups/restore verification, clean-machine installs on Windows/macOS/Linux, and live website-to-PC execution remain unimplemented or unverified. The Companion still refuses every remote command.
- Not production-ready; PR16 remains draft and unmerged.

Additional: `pnpm deps hash` and `nix flake check` already failed on 87752879 (stale `nix/pnpm-deps-hash`; Nix unavailable here to recompute) - unresolved internal work. Supabase advisors: leaked-password protection disabled (owner dashboard setting), 16 RLS-no-policy INFO tables (service-only by design, unverified), SECURITY DEFINER-executable WARNs consistent with existing RPC pattern.

## Continuation 2 (coding-only pass)

- CodeQL on 21579340: high alerts cleared; 4 medium (test-script network-data-to-file warnings) remain; result `neutral`.
- Desktop UI shard 3/8 failed on 21579340 because the format-string fix changed the shape of a logged line; the test now reads the full logged line (same contract) - local gateway/profile tests pass, full UI project run pending.
- Added: portal 'Your computers' list/revoke (production RPCs `ocade_my_computers`, `ocade_revoke_my_computer`, SQL test passing), Help section, render module with 12 portal tests, bounded BYOK body read, opt-in Windows startup for the Companion. None deployed to ocade.in.
- Still not done: Companion execution path, canonical-engine task integration, customer frontend, installers, native Windows-ARM/nix-hash CI failures, signing and live customer journeys. Not production-ready.
