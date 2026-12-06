# OCADE production status

Updated: 2026-12-07 (Asia/Calcutta). **Not ready for customer launch.** This report records observed status;
it is not a release acceptance certificate.

| Item | Verified status |
| --- | --- |
| Final verified main commit | Not established. Last inspected main: `9f6242b8a939002dfa8fce7856db3f0f710a5048`. |
| Verified repair checkpoint | `77f21125cd4e7afc91ed8c6ade79f2b3a0184714`, pushed and independently matched with `git ls-remote`. |
| Pull request | [#16](https://github.com/CARCC-OCADE/OCADE-AGI/pull/16), draft and unmerged. |
| Production website | [ocade.in](https://ocade.in), existing deployment preserved; replacement not deployed. |
| Supabase | `sazhgaisyhkdbrooycdv`, healthy. Staging was not used. |
| Worker | `ocade-web`, both production hostnames routed; no Workers Builds trigger. |
| Release endpoint | [releases.ocade.in](https://releases.ocade.in), no verified signed Companion publication. |
| Installer download links | None verified for OCADE Companion. |
| Live website-to-PC execution | Not demonstrated. |

## Checklist and verification

Original checklist: **509/663 records (76.77%)** have scoped verification: 195 local and 314 hosted.
**154 remain pending.** Passing-file receipts exclude skipped files. Several aggregate CI lanes
and final-main acceptance remain pending. Release acceptance remains **2/12 groups (16.7%)**.
Additional integration requirements are in `PRODUCTION_INTEGRATION_REQUIREMENTS.json`; they do not
increase the original checklist's denominator or imply release completion.

Current local evidence includes 94 Python repair tests, seven notarization contracts, three real packaging
compatibility tests, 320 root JavaScript tests (one host skip), 22 human-only approval contracts, 61 native
packaging tests (two host skips), the full desktop native project (4,663 tests, 56 host skips), desktop typechecking, 2,076 TUI tests, 641 dashboard tests with typechecking and lint, and all 23
repository checks. The later Python repair batch passes 345 tests (nine native skips), and CIMD passes 48 tests.
The 24-file desktop UI repair batch passes 396 tests; release-notes siblings pass 40 tests.
The earlier full UI run is recorded as failed, not a complete passing rerun. The complete TUI check passes 2,076 tests with zero lint errors (two warnings).
`PRODUCTION_EVIDENCE.json` indexes private receipts by hash. `PROGRESS.md` records failed and incomplete runs too.
A separate real Linux backend exercise opens a scratch editor, captures its tree and screenshot, types and saves text, independently reads the exact file contents and closes the window. Unsupported background input is refused; explicit foreground delivery works. This covers one local editor path, not pairing or website-to-PC execution. Cross-platform signing and live customer journeys remain incomplete.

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
and the compiled bundle pass locally, as do 48 CIMD contracts. Public HTTPS delivery remains blocked by the
workspace proxy (CONNECT 403), so production OAuth acceptance is still pending. `ocade-web` is preserved.
The deployed TanStack/Nitro site's editable source is absent from the authoritative checkout; `web/` is a
local dashboard and `website/` is documentation. Replacing the live site with either would not establish
the requested customer application. Automatic deployment, rollback drills and complete public endpoint
checks remain pending.

## Remaining work and blockers

Internal unfinished work includes complete security disposition, remaining reproducible failures,
frontend/cloud/engine integration, the finished Companion, and independent verification of all customer
features. These are not reclassified as external blockers.

External constraints currently include production endpoint network access awaiting a completed settings
confirmation, security-alert API permissions, unverified access to code-signing/notarization credentials and clean interactive
Windows/macOS test systems. Signing-secret metadata itself returns HTTP 403; account credentials are not claimed absent.
Linux driver doctor reports `ok` with the actual display and session-bus environment; shared CUA initialization still fails. No signed installer, finished-site deployment, final launch SHA,
full platform support or website-to-PC demonstration is claimed.
