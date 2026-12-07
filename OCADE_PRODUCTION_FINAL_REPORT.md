# OCADE production status

Updated: 2026-12-07 (Asia/Calcutta). **Not ready for customer launch.** This report records observed status;
it is not a release acceptance certificate.

| Item | Verified status |
| --- | --- |
| Final verified main commit | Not established. Last inspected main: `9f6242b8a939002dfa8fce7856db3f0f710a5048`. |
| Verified repair checkpoint | `139771cdb3d58e2fdb4f36b33a3878f8514edaa5`, pushed and independently matched; fresh required CI remains incomplete. |
| Pull request | [#16](https://github.com/CARCC-OCADE/OCADE-AGI/pull/16), draft and unmerged. |
| Production website | [ocade.in](https://ocade.in), existing deployment preserved; replacement not deployed. |
| Supabase | `sazhgaisyhkdbrooycdv`, healthy. Staging was not used. |
| Worker | `ocade-web`, both production hostnames routed; no Workers Builds trigger. |
| Release endpoint | [releases.ocade.in](https://releases.ocade.in), no verified signed Companion publication. |
| Installer download links | None verified for OCADE Companion. |
| Live website-to-PC execution | Not demonstrated. |

## Latest live integration evidence

Production Supabase password login, authenticated identity, refresh and profile isolation pass
for a synthetic preconfirmed ordinary account. Google authorization redirects correctly;
real Google consent and customer email verification remain untested. The actual browser login, real online chat, history reopening from Supabase, logout and signed-out reload also pass for the synthetic account. Credentials and sessions
were sent directly to Supabase, never to Cloudflare Browser Rendering, as the owner required.

Real generation on the previous Gemini default fails with UNAVAILABLE. The existing primary
key successfully generates with pinned Gemini 3.5 Flash Lite. A separate authenticated candidate
Edge Function now streams a real “I am OCADE.” answer, token usage and a final event through
single-use permit enforcement. Production version 15 now runs this repair with JWT verification enabled. Every executable file in deployment readback matches source. Live inference passes; anonymous requests return 401 and permit replay returns 409. The permit is finalized and charged once.

The owner forbids Lovable and R2 changes. Use Cloudflare hosting and production Supabase for
customer authentication, database and storage. Native keychain and signed installer acceptance
are still pending; no website-to-PC execution is claimed.

## Checklist and verification

Original checklist: **661/663 records (99.70%)** have scoped verification: 195 local and 466 hosted.
**2 remain pending.** Passing-file receipts exclude skipped files. Several aggregate CI lanes
and final-main acceptance remain pending. Release acceptance remains **2/12 groups (16.7%)**.
Additional integration requirements are in `PRODUCTION_INTEGRATION_REQUIREMENTS.json`; they do not
increase the original checklist's denominator or imply release completion.

Current local evidence includes 94 Python repair tests, seven notarization contracts, three real packaging
compatibility tests, 322 root JavaScript tests (one host skip), 22 human-only approval contracts, 61 native
packaging tests (two host skips), the full desktop native project (4,663 tests, 56 host skips), desktop typechecking, 2,076 TUI tests, 641 dashboard tests with typechecking and lint, and all 23
repository checks. The later Python repair batch passes 345 tests (nine native skips), and CIMD passes 48 tests.
The 24-file desktop UI repair batch passes 396 tests; release-notes siblings pass 40 tests.
The earlier full local UI run failed; the later hosted checkpoint passes all eight exhaustive UI shards. The complete TUI check passes 2,076 tests with zero lint errors (two warnings).
`PRODUCTION_EVIDENCE.json` indexes private receipts by hash. `PROGRESS.md` records failed and incomplete runs too.
A separate real Linux backend exercise opens a scratch editor, captures its tree and screenshot, types and saves text, independently reads the exact file contents and closes the window. Unsupported background input is refused; explicit foreground delivery works. This covers one local editor path, not pairing or website-to-PC execution. Cross-platform signing and live customer journeys remain incomplete.

The earlier `6c697992` hosted checkpoint passes Windows/macOS native frontend contracts and all six Python shards.
The later `b101377e` checkpoint passes every JavaScript matrix leg and the required aggregate, including
all eight Desktop UI shards. Linux desktop E2E remains cancelled. Python shard 2 fails a stale workflow
step-name assertion; its corrected cache-cleanup contract passes locally, with hosted rerun pending.
The repaired native Linux boot reaches the actual gateway after explicit PM runtime selection; its
welcome UI is completed through normal controls. All three focused chat E2E tests pass, including
mock-provider prompt witnesses, transcript completion, steering, queueing and cancellation. The complete
84-test attempt was stopped at storage exhaustion: 12 passed, seven failed, two interrupted, one skipped
and 62 not run. Hosted reruns and final-main acceptance are still pending.
The JavaScript CI repair retains every discovered workspace check and uses eight exhaustive UI shards,
with a mandatory final aggregate preserving the original required-check name.

Six additional real Linux E2E cases now pass for stale/pushed display status and two-gateway profile selection.
A new bounded public-endpoint workflow is implemented with three behavior contracts; actual public HTTP
receipts remain pending. It tests no customer login or remote execution.

An explicit native Companion connection mode is implemented in the existing Electron entry. It requires
local pairing consent, stores only an encrypted private identity, signs production protocol exchanges,
rejects broker commands and revokes local access even offline. This is a connection-only development
phase, not a shipped installer or verified website-to-PC execution. Mock-keystore/native-UI contracts
do not establish clean-machine acceptance. No remote computer-control capability was launched.

## Security and infrastructure

The npm registry audit reports zero advisories across 1,190 workspace dependencies. Filelock 4.3.0 and glob
14.0.7 are locked, with actual callback/Promise packaging compatibility verified. Hosted OSV run [47635677930](https://github.com/CARCC-OCADE/OCADE-AGI/actions/runs/47635677930)
confirms the earlier 32 advisories are reduced to one inactive chrono maintenance finding, with no patched
upstream release. The local OSV API query is blocked by workspace policy. CodeQL alert access returns HTTP 403 through the available CLI; the earlier large alert inventory
is not disposed of. **Zero unresolved vulnerabilities is not established.** No scanner ignores or security
gate waivers were introduced.

All 40 public Supabase tables have RLS enabled and both storage buckets are private. A transactionally
rolled-back role-level check verifies two non-staff accounts cannot read other accounts' rows across
21 readable user_id tables plus profiles. Claims were injected at the database level; this does not test
real login, token verification or browser sessions. No schema or customer records were removed, and no
backup restore has been verified. Existing integration secrets were preserved. Production migration `20261206100231` adds three actor foreign-key
indexes; catalog checks show all valid and ready, and the performance advisor reports no unindexed foreign keys.

Cloudflare's private model bucket has no public endpoint enabled. Production routes and observability exist.
A separate `ocade-oauth-metadata` Worker now serves only the configured public OAuth metadata route.
Its upload and exact source readback match; workers.dev and preview URLs are disabled. Two handler contracts
and the compiled bundle pass locally, as do 48 CIMD contracts. Hosted run 47747626173 independently confirms public HTTPS metadata delivery (200),
identity and nosniff. Local direct requests remain blocked. Real OAuth authorization acceptance is still pending. `ocade-web` is preserved.
The deployed TanStack/Nitro site's editable source is absent from the authoritative checkout; `web/` is a
local dashboard and `website/` is documentation. Replacing the live site with either would not establish
the requested customer application. Automatic deployment, rollback drills and complete public endpoint
checks remain pending.

The new complete root JavaScript run failed when storage saturated and its invocation lacked the
selected OCADE Python interpreter. The earlier 322-test pass remains a prior-checkpoint receipt; the
correctly provisioned current rerun passes 324 tests, types and lint. Full Desktop E2E also has unresolved failures; focused
passing journeys do not dispose of them. Hosted PM bundles pass on Linux x64/ARM64, macOS ARM64 and
Windows x64 and Windows ARM64. Both the PM bundle workflow and Windows SDK workflow now pass on
the available native public runner; this does not establish signed Companion installation acceptance.

## Remaining work and blockers

Internal unfinished work includes complete security disposition, remaining reproducible failures,
frontend/cloud/engine integration, the finished Companion, and independent verification of all customer
features. These are not reclassified as external blockers.

External constraints currently include security-alert API permissions, unverified access to code-signing/notarization credentials and clean interactive
Windows/macOS test systems. Signing-secret metadata itself returns HTTP 403; account credentials are not claimed absent.
Linux driver doctor reports `ok` with the actual display and session-bus environment; shared CUA initialization still fails. No signed installer, finished-site deployment, final launch SHA,
full platform support or website-to-PC demonstration is claimed.

## Latest continuation receipts

All 1,932 Desktop UI files pass across eight hosted shards at `b101377e`; all 17 JavaScript
matrix legs and the aggregate pass. Native Windows SDK and all five PM bundle targets pass.
The umbrella CI remains failed: Python shard 2 has the repaired stale step-name assertion,
three sibling shards and Linux Desktop E2E were cancelled. No final-main acceptance is claimed.

Six live Linux display/profile-rail cases and two mock-provider cross-gateway cases pass.
The updated group approval journey independently verifies command visibility, no pre-consent
approval, a single task-fenced approval and a reply delivered in the room. A broader root
JavaScript run has 326 passed, two failed and one host skip; the corrected three-file focused
rerun passes all 36 contracts. Complete E2E lint and types pass; E2E is now part of the normal
Desktop lint gate. The owner-isolation journey passes repeated A → B → A configuration cycles across two real
gateways, with independent file/RPC witnesses and clean teardown.

The private Worker backup now contains all 144 deployed server modules with individual hashes;
no source maps or editable customer frontend were recovered. This is not a verified complete
production restore. Local public HTTP probes remain unavailable. Hosted run 47747626173 verifies five public checks,
including deployed metadata and the database API-key boundary. Its device probe fails with 426 because
it omitted the required protocol version; corrected protocol/timestamp requests retain a strict 401
expectation and await fresh hosted verification.

Native keychain verification is now implemented for six actual hosted OS/architecture targets,
with no passing target claimed yet. It tests real encryption, restored signatures and local revocation
using disposable test storage; no private identity files enter artifacts. This does not establish
customer pairing, signed Companion installation, updates or complete platform support.
