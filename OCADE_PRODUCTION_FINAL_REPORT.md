# OCADE production status

Updated: 2026-12-06. **Not ready for customer launch.** This report records observed status;
it is not a release acceptance certificate.

| Item | Verified status |
| --- | --- |
| Final verified main commit | Not established. Last inspected main: `9f6242b8a939002dfa8fce7856db3f0f710a5048`. |
| Development checkpoint on entry | `5fe3b68f0e007db93c634f3253f98bcc58954512`; continuation changes under review. |
| Pull request | [#16](https://github.com/CARCC-OCADE/OCADE-AGI/pull/16), draft and unmerged. |
| Production website | [ocade.in](https://ocade.in), existing deployment preserved; replacement not deployed. |
| Supabase | `sazhgaisyhkdbrooycdv`, healthy. Staging was not used. |
| Worker | `ocade-web`, both production hostnames routed; no Workers Builds trigger. |
| Release endpoint | [releases.ocade.in](https://releases.ocade.in), no verified signed Companion publication. |
| Installer download links | None verified for OCADE Companion. |
| Live website-to-PC execution | Not demonstrated. |

## Checklist and verification

Original checklist: **131/663 records (19.76%)** have scoped local validation. Original native CI lanes
and final-main acceptance remain pending. Release acceptance remains **2/12 groups (16.7%)**.
Additional integration requirements are in `PRODUCTION_INTEGRATION_REQUIREMENTS.json`; they do not
increase the original checklist's denominator or imply release completion.

Current local evidence includes 94 Python repair tests, seven notarization contracts, three real packaging
compatibility tests, 641 dashboard tests with typechecking and lint, and all 23 repository checks.
`PRODUCTION_EVIDENCE.json` indexes private receipts by hash. `PROGRESS.md` records failed and incomplete runs too.
Cross-platform, interactive, signing and live customer journeys are not covered by Linux unit/build results.

## Security and infrastructure

The npm registry audit reports zero advisories across 1,190 workspace dependencies. Filelock 4.3.0 and glob
14.0.7 are locked, with actual callback/Promise packaging compatibility verified. A full OSV rescan has not
completed locally: the workspace blocks `api.osv.dev`. The inactive locked chrono maintenance finding
remains. CodeQL alert access returns HTTP 403 through the available CLI; the earlier large alert inventory
is not disposed of. **Zero unresolved vulnerabilities is not established.** No scanner ignores or security
gate waivers were introduced.

All 40 public Supabase tables have RLS enabled and both storage buckets are private. A transactionally
rolled-back role-level check verifies two non-staff accounts cannot read other accounts' rows across
21 readable user_id tables plus profiles. Claims were injected at the database level; this does not test
real login, token verification or browser sessions. No schema or customer records were removed, and no
backup restore has been verified. Existing integration secrets were preserved.

Cloudflare's private model bucket has no public endpoint enabled. Production routes and observability exist.
The deployed TanStack/Nitro site's editable source is absent from the authoritative checkout; `web/` is a
local dashboard and `website/` is documentation. Replacing the live site with either would not establish
the requested customer application. Automatic deployment, rollback drills and complete public endpoint
checks remain pending.

## Remaining work and blockers

Internal unfinished work includes complete security disposition, remaining reproducible failures,
frontend/cloud/engine integration, the finished Companion, and independent verification of all customer
features. These are not reclassified as external blockers.

External constraints currently include production endpoint network access awaiting a completed settings
confirmation, security-alert API permissions, code-signing/notarization credentials and clean interactive
Windows/macOS test systems. No signed installer, successful production deployment, final launch SHA,
full platform support or live computer-control demonstration is claimed.
