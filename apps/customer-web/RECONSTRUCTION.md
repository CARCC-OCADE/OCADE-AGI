# RECONSTRUCTION: customer web app (`ocade-web`)

Reconstructed from the deployed Worker bundle (TanStack Start / Nitro SSR, 144 multipart parts, no
sourcemaps). This is a **best-effort reconstruction**, not the original source. Module names and
paths come from the bundle's comment headers, the TanStack route manifest and `filename:` fields in
`createServerFn` calls. Anything marked "guessed" is an inference, not recovered text.

## Scope

- Output: `apps/customer-web/` only (plus this file). Nothing deployed, no `wrangler publish`, no
  Cloudflare or Supabase write calls.
- No secrets. The bundle hard-codes the project URL and publishable key; they were NOT copied.
  The app reads `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (browser) and
  `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` (server runtime) from the environment.
- No service-role binding or client. Every server function runs as the caller through
  `requireSession`, so RLS applies. Modules that import the service-role client are excluded.
- Payment is disabled. Pricing shows "Not available yet." and nothing is charged; no checkout.

## Routes found in the bundle

Route tree from `_ssr/router-CbuqDVNT.mjs` and the manifest `_tanstack-start-manifest_v-DtxrX5ru.mjs`.

| Path | Status | Source |
|---|---|---|
| `/` | Placeholder | src/routes/index.tsx (Chat not reconstructed) |
| `/_authenticated (pathless layout)` | Reconstructed | src/routes/_authenticated/route.tsx |
| `/library` | Partly reconstructed | src/routes/_authenticated/library.tsx (tombstone sweep omitted) |
| `/admin` | Not reconstructed | Staff/Owner console (`_authenticated/admin`) |
| `/about` | Reconstructed | src/routes/about.tsx |
| `/help` | Reconstructed | src/routes/help.tsx |
| `/ocade-jarvis` | Not reconstructed | JARVIS (`validateSearch` c/connect/voice/ask/from) |
| `/pricing` | Partly reconstructed | src/routes/pricing.tsx (no checkout, payment disabled) |
| `/privacy` | Reconstructed | src/routes/privacy.tsx |
| `/reset-password` | Reconstructed | src/routes/reset-password.tsx |
| `/terms` | Reconstructed | src/routes/terms.tsx |
| `/robots.txt` | Reconstructed | src/routes/robots[.]txt.ts |
| `/sitemap.xml` | Reconstructed | src/routes/sitemap[.]xml.ts |
| `/auth/` | Reconstructed | src/routes/auth.index.tsx |
| `/auth/callback` | Reconstructed | src/routes/auth.callback.tsx |
| `/auth/challenge` | Partly reconstructed | src/routes/auth.challenge.tsx (TOTP only) |
| `/auth/verify` | Reconstructed | src/routes/auth.verify.tsx |
| `/_authenticated/account` | Written, not reconstructed | src/routes/_authenticated/account.tsx (sign out and account deletion request; no bundle source) |
| `/agent/$file` | Not reconstructed | Device Agent download (R2 binding OCADE_MODELS) |
| `/api/jarvis/continue` | Not reconstructed | JARVIS API route |
| `/api/jarvis/device` | Not reconstructed | JARVIS API route |
| `/api/jarvis/enroll` | Not reconstructed | JARVIS API route |
| `/api/offline/bytes/$release` | Not reconstructed | Offline model bytes |

## `_ssr` module map (103 modules)

Each `_ssr` module, its status, and the source file it was recovered into (or why it was not).
Status key: **Reconstructed** (written, close to the bundle), **Partly reconstructed** (written
without the listed parts), **Placeholder**, **Framework / generated** (not authored by OCADE),
**Not reconstructed** (excluded; reason given).

| # | Bundle module | Status | Source / reason |
|---|---|---|---|
| 001 | `AuthShell-CNcC1ItF.mjs` | Reconstructed | src/components/AuthShell.tsx |
| 002 | `admin-Cp-2U_Qz.mjs` | Not reconstructed | Staff console (`/admin`); excluded from this pass |
| 004 | `AppShell-BdyRnEdC.mjs` | Partly reconstructed | src/components/AppShell.tsx (usage meter, staff link, settings panel, JARVIS destination omitted) |
| 005 | `send.server-BM2lqYCi.mjs` | Not reconstructed | Server email sending, service role; excluded |
| 007 | `JarvisBubble-D4lHhXyd.mjs` | Not reconstructed | JARVIS bubble; excluded |
| 008 | `mfa-Dp7-qHhf.mjs` | Partly reconstructed | src/lib/auth/assurance.ts (recovery-code path excluded) |
| 009 | `reset-password-CIawZ2bt.mjs` | Reconstructed | src/routes/reset-password.tsx |
| 010 | `staff.functions-DArsGPDZ.mjs` | Not reconstructed | Staff server functions; excluded |
| 011 | `auth.verify-C0tZ4Tbd.mjs` | Reconstructed | src/routes/auth.verify.tsx |
| 016 | `background-model.server-Cl1sMUWH.mjs` | Not reconstructed | Offline model server; excluded |
| 017 | `device-identity-BEi14lgh.mjs` | Not reconstructed | Device identity for Device Agent / offline; excluded |
| 018 | `docs.server-DuD1jjqK.mjs` | Not reconstructed | Docs server functions; not a customer route in this pass |
| 020 | `offline-allowance-Bqhh6Zdi.mjs` | Not reconstructed | Offline allowance; excluded |
| 021 | `route-v5jeT9uq.mjs` | Reconstructed | src/routes/_authenticated/route.tsx (error component) |
| 022 | `pricing-CYEbIY17.mjs` | Partly reconstructed | src/routes/pricing.tsx, src/lib/commercial/pricing.ts (checkout and current-tier lookup omitted; payment disabled) |
| 023 | `use-voice-Cxf-j1k4.mjs` | Not reconstructed | Voice input hook; excluded |
| 025 | `browser-wasm-CP3gA1kV.mjs` | Not reconstructed | Offline inference runtime; excluded |
| 026 | `createServerRpc-Dt1T0XP5.mjs` | Framework / generated | TanStack Start RPC runtime; generated by the framework |
| 027 | `entitlement-resolver-BlqrOj5A.mjs` | Not reconstructed | Commercial entitlement; excluded |
| 029 | `offline-lease-COBgHBcp.mjs` | Not reconstructed | Offline lease; excluded |
| 030 | `unsynced-turns-CWCMC3ur.mjs` | Not reconstructed | Offline turn queue; excluded |
| 031 | `offline-usage.functions-rnIX27Rw.mjs` | Not reconstructed | Offline usage server functions; excluded |
| 032 | `protocol-PGJkkA5c.mjs` | Not reconstructed | JARVIS protocol; excluded |
| 033 | `staff.functions-CydcuDrN.mjs` | Not reconstructed | Staff functions (readMyStaff) for the console link; excluded |
| 034 | `start-D8dLsMRB.mjs` | Reconstructed | src/start.ts |
| 036 | `about-Cgc8aQ8M.mjs` | Reconstructed | src/routes/about.tsx |
| 037 | `library.functions-CX-Tdkn7.mjs` | Framework / generated | Client RPC stub for the library server functions; source is library.functions-D5R9imKW |
| 038 | `server-DZMskiD4.mjs` | Framework / generated | TanStack Start server entry; framework |
| 041 | `account-data.functions-Bm_YqIVJ.mjs` | Not reconstructed | Account data export and deletion; excluded |
| 042 | `client.server-DfwwBbQp.mjs` | Not reconstructed | Service-role Supabase client; deliberately excluded |
| 043 | `isolation-upgrade-BPcxEbm1.mjs` | Partly reconstructed | src/lib/security/isolation.ts (`upgradeIsolationInBrowser` not written) |
| 044 | `offline-lease.server-BMTF_K8w.mjs` | Not reconstructed | Offline lease server; excluded |
| 045 | `task-authority.server-_WkJalcQ.mjs` | Not reconstructed | JARVIS task authority; excluded |
| 046 | `assurance-middleware-UKIV9pKf.mjs` | Not reconstructed | Server-side AAL middleware (`requireAssurance`, `decideAssurance`, `assuranceFromClaims`, `HIGH_RISK`); not written. The request-time second-factor check is `requireSession` in src/lib/security/session-guard.ts, an RPC check and not a port of this module |
| 047 | `auth.callback-C5U5Z0nQ.mjs` | Reconstructed | src/routes/auth.callback.tsx |
| 048 | `offline-usage.functions-DyyB239J.mjs` | Not reconstructed | Offline usage server functions; excluded |
| 049 | `routes-DdeXwT-J.mjs` | Not reconstructed | Chat page (about 2,350 lines); placeholder in src/routes/index.tsx |
| 050 | `auth.challenge-D8BOrqUu.mjs` | Partly reconstructed | src/routes/auth.challenge.tsx (TOTP only; recovery codes excluded) |
| 051 | `auth.index-CD4xHyMZ.mjs` | Reconstructed | src/routes/auth.index.tsx |
| 052 | `library.functions-D5R9imKW.mjs` | Partly reconstructed | src/lib/library/library.functions.ts (tombstone sweep omitted) |
| 053 | `runtime-activation-D3DiTPxe.mjs` | Not reconstructed | Offline runtime activation; excluded |
| 054 | `server-DP6VgDFV.mjs` | Framework / generated | TanStack Start server runtime; framework |
| 055 | `access.functions-tlXtYNLo.mjs` | Not reconstructed | Admin access functions; excluded |
| 056 | `library-y2PuqjZr.mjs` | Reconstructed | src/routes/_authenticated/library.tsx |
| 057 | `otp-BcrQumtW.mjs` | Reconstructed | src/lib/auth/otp.ts |
| 060 | `delivery-signature-DdOS7FLD.mjs` | Not reconstructed | Notification delivery signatures; excluded |
| 061 | `device.server-zk54IEbm.mjs` | Not reconstructed | Device server; excluded |
| 063 | `bubble-state-xBsJHMXv.mjs` | Not reconstructed | JARVIS bubble state; excluded |
| 064 | `generation-gate-yaLLmJrP.mjs` | Not reconstructed | Generation gate; excluded |
| 065 | `media-type-DN4WCvFY.mjs` | Reconstructed | src/lib/media-type.ts |
| 066 | `offline-release-DbaPVDt4.mjs` | Not reconstructed | Offline release metadata; excluded |
| 067 | `offline-release.functions-rzvChGZf.mjs` | Not reconstructed | Offline release server functions; excluded |
| 068 | `throttle-D92_qpwk.mjs` | Reconstructed | src/lib/auth/throttle.ts |
| 069 | `usage.functions-Bp4L_RMa.mjs` | Not reconstructed | Usage metering server functions; excluded |
| 071 | `read-all-BsVbKvQX.mjs` | Reconstructed | src/lib/supabase/read-all.ts |
| 072 | `rpc-null-w5GhbtaH.mjs` | Not reconstructed | Trivial RPC null helper; not needed by reconstructed code |
| 074 | `BrandMark-iQxLvrih.mjs` | Reconstructed | src/components/BrandMark.tsx |
| 075 | `privacy-M8un5zH3.mjs` | Reconstructed | src/routes/privacy.tsx |
| 076 | `recovery.functions-B22MSq9a.mjs` | Not reconstructed | Recovery codes (service role); excluded |
| 078 | `legal-document-meta-BDHYxt1s.mjs` | Reconstructed | src/lib/legal/legal-content.ts (generated data, extracted mechanically) |
| 079 | `schedule-time-BY4XhCxB.mjs` | Not reconstructed | JARVIS schedule time; excluded |
| 080 | `terms-BL52c8NT.mjs` | Reconstructed | src/routes/terms.tsx |
| 081 | `offline-counter-R9xl1GOt.mjs` | Not reconstructed | Offline counter; excluded |
| 082 | `ssr.mjs` | Partly reconstructed | src/integrations/supabase/configuration.ts, src/lib/security/public-response.ts, src/lib/security/error-page.ts, src/lib/release.ts, src/lib/security/isolation.ts |
| 086 | `PublicPage-D1tdf9eS.mjs` | Reconstructed | src/components/PublicPage.tsx |
| 087 | `on-demand-D6fJPQbN.mjs` | Not reconstructed | On-demand model loading; excluded |
| 091 | `router-CbuqDVNT.mjs` | Partly reconstructed | src/router.tsx, src/routes/__root.tsx, src/components/AppearanceProvider.tsx, src/components/ErrorBoundary.tsx, src/components/LegalBlocks.tsx, src/lib/auth/session.ts, src/lib/auth/safe-next.ts, src/lib/auth/assurance.ts, src/lib/public-identity.ts, src/lib/hydration.ts, src/lib/cn.ts. Not written: the chat, JARVIS, admin, usage, offline and device-identity exports of this shared chunk, plus `Pending`, `tightestWindow`, `describeReset`, `useCommercialUsage`, `useSettingsPanel`, `useModalFocus` (used only by omitted or inline parts) |
| 092 | `wllama-CTR_7Hx7.mjs` | Not reconstructed | Offline model runtime; excluded |
| 094 | `account.functions--rrcVz7z.mjs` | Not reconstructed | Account server functions; excluded |
| 095 | `ocade.functions-BVa1P9kH.mjs` | Not reconstructed | Chat server functions; excluded |
| 096 | `route-PHzfkCRA.mjs` | Reconstructed | src/routes/_authenticated/route.tsx |
| 097 | `sessions.functions-rTijJ_vA.mjs` | Not reconstructed | Session management functions; excluded |
| 098 | `supabase-ledger-DPrnF_Uv.mjs` | Not reconstructed | Usage ledger; excluded |
| 099 | `wllama-DTIKcjZz.mjs` | Not reconstructed | Offline model runtime; excluded |
| 102 | `ocade-jarvis-BL6celbz.mjs` | Not reconstructed | JARVIS route (`/ocade-jarvis`); excluded |
| 104 | `permissions-CVT3Uswe.mjs` | Not reconstructed | JARVIS permissions; excluded |
| 105 | `release.functions-BQZX27vb.mjs` | Not reconstructed | Device Agent release functions; excluded |
| 108 | `access.functions-BkUzz_FT.mjs` | Not reconstructed | Admin access functions; excluded |
| 109 | `background.server-OB5CKd6M.mjs` | Not reconstructed | Background server functions; excluded |
| 110 | `empty-plugin-adapters-CeyhLWeJ.mjs` | Framework / generated | Build-time adapter stub; not authored |
| 114 | `erase.server-cXcE9zmt.mjs` | Not reconstructed | Account erase server; excluded |
| 115 | `wasm-threads-Csg981BB.mjs` | Not reconstructed | Offline runtime; excluded |
| 117 | `agent-Dv3HXtJI.mjs` | Not reconstructed | Device Agent; excluded |
| 118 | `client-fwjaTIgC.mjs` | Reconstructed | src/integrations/supabase/client.ts (publishable key only; no service-role client) |
| 119 | `configuration-message-BG8EKQxv.mjs` | Reconstructed | src/integrations/supabase/configuration-message.ts |
| 120 | `tombstones.server-BPdgdOCC.mjs` | Not reconstructed | Tombstone sweep, service role; omitted |
| 122 | `createSsrRpc-ZrGL3Qar.mjs` | Framework / generated | TanStack Start RPC runtime; framework |
| 123 | `help-CN02GUdv.mjs` | Reconstructed | src/routes/help.tsx, src/lib/help/faq.ts (FAQ data extracted mechanically) |
| 124 | `jarvis.functions-D05Y2n0C.mjs` | Not reconstructed | JARVIS server functions; excluded |
| 125 | `model-vault-DEX5nDIC.mjs` | Not reconstructed | Model vault; excluded |
| 126 | `online-client-B_57Fne2.mjs` | Not reconstructed | Online client; excluded |
| 127 | `push-device-BPuJRF15.mjs` | Not reconstructed | Push device registration; excluded |
| 128 | `session-middleware-tIUL6slc.mjs` | Reconstructed | src/lib/security/session-guard.ts |
| 131 | `contract-CROFWjIC.mjs` | Not reconstructed | Contract module (not identified); excluded |
| 132 | `oauth-errors-Bywx1_XC.mjs` | Reconstructed | src/lib/auth/oauth-errors.ts |
| 133 | `release-BHRVV1T4.mjs` | Partly reconstructed | src/lib/release.ts (`OCADE_RELEASE_VERSION` only, value guessed; Device Agent helpers `agentFileKey`, `agentFileHeaders`, `agentReleaseFrom` not written) |
| 134 | `session-failure-DFN43Jcp.mjs` | Reconstructed | src/lib/auth/session-failure.ts |
| 135 | `task-row-CvmQAUcc.mjs` | Not reconstructed | JARVIS task rows; excluded |
| 136 | `use-generation-permit-CiI75gk_.mjs` | Not reconstructed | Generation permits; excluded |
| 139 | `installation-browser-Bk6tcv9G.mjs` | Not reconstructed | Offline installation; excluded |
| 140 | `preferences-CcpMTiab.mjs` | Not reconstructed | Notification preferences; excluded |
| 141 | `sessions.functions-CjBgQY3_.mjs` | Not reconstructed | Session management functions; excluded |
| 142 | `usage-policy-D-_dBVPR.mjs` | Not reconstructed | Usage policy; excluded |

## Other bundle parts

- `_libs/` (34 modules): vendored npm chunks (React, TanStack, Supabase, zod, sonner, react-markdown,
  lucide-react, tailwind-merge, clsx, h3/srvx, unified/mdast/hast, and so on). Not source. They are
  provided by the `package.json` dependencies instead.
- `_chunks/` (4 modules): `schedules.server`, `send.server`, `client.server` (service-side, excluded),
  `ssr-renderer` (framework).
- `_runtime.mjs`: Nitro runtime shim. Not source.
- `_tanstack-start-manifest_v-DtxrX5ru.mjs`: route manifest. Used to recover source paths; not source.
- `index.mjs`: Nitro Cloudflare entry. Replaced by the `vite build` output of `nitro` with preset
  `cloudflare-module`.

## Unrecoverable

- Design system: the original Tailwind theme, CSS tokens and `styles.css`. Class names survive in the
  TSX, but the tokens and the global CSS are guessed (see below).
- Chat (`routes-DdeXwT-J`, about 2,350 lines) and everything it uses (JARVIS, voice, offline inference,
  wllama, generation permits). `/` is a placeholder.
- JARVIS, admin / owner console, Device Agent, offline mode and notification delivery.
- Service-role modules (`client.server`, `tombstones.server`, `send.server`, `recovery.functions`):
  deliberately absent.
- Database types (`src/integrations/supabase/types.ts`). The client is untyped (`any` rows).
- Exact original comments, original file layout and original function bodies. Names come from chunk
  headers; bodies are close to the compiled code but not identical.
- Recovery-code path (`redeemRecoveryCode`, service role) in the challenge page.
- Library tombstone sweep (`sweepTombstones`, service role). Deletes do not report `pending`.

## Guessed or deviating

- Version ranges in `package.json`. Installed versions are inside each range. `lucide-react` is
  installed at 0.577.0, which is in range but not the bundle's 0.575.0.
- `nitro` is pinned to the RC `3.0.261103-rc` range. `nitro@3.0.0` declares an optional peer
  `vite ^7`, which conflicts with the `vite >=8` required by `@tanstack/react-start@1.170.1`. The RC
  has no such peer, and it falls outside the repo's 14-day `minimumReleaseAge`.
- Env var names (see Scope). The server names are chosen to match the bundle.
- `src/styles.css`: minimal guessed tokens (dark default background, light class, skip link).
- `wrangler.jsonc`: `name` `ocade-web`, `compatibility_date` 2026-01-01, `nodejs_compat`. No bindings.
  `main` and `assets` are removed because Nitro overrides `main`.
- `ErrorBoundary` fallback text, part of the About page sentence after "pronounced", and the
  `release.ts` version `0.1.0`.
- `sitemap.xml` origin `https://ocade.in` and the public page list are taken from the bundle.

## Verification

Run from `apps/customer-web/`. Dependencies were installed with `npm install --no-package-lock`
(no lockfile is committed for this app).

- `npx --no-install tsc --noEmit`: **pass** (exit 0, no output).
- `npx vite build`: **pass** (exit 0). Generates `src/routeTree.gen.ts` and `.output/` for the
  Nitro `cloudflare-module` preset. Only chunk-size warnings.
- Secret scan over `src`, `wrangler.jsonc`, `vite.config.ts`, `.env.example`, `package.json`,
  `tsconfig.json` for the project ref, `sb_publishable_` / `sb_secret_` values, JWT-shaped strings,
  `service_role`, `SERVICE_ROLE`, PEM headers and provider key prefixes: **no secret values found.**
  The only matches are the key-format prefixes used to detect new-style keys in `client.ts` and
  `session-guard.ts`.
- Not run: `wrangler dev`, runtime tests against Supabase, and a browser check.

## Added after the reconstruction

- Sign out: a button under the account row in `src/components/AppShell.tsx`, using
  `src/lib/auth/sign-out.ts` (local scope, then `/auth`).
- Account deletion request: `src/routes/_authenticated/account.tsx` and
  `src/lib/account/account.functions.ts`. The server function calls the RPC
  `ocade_request_account_deletion` through `requireSession`. **The RPC is not defined in this
  repository, and no migration for it exists.** Until it is deployed, the request fails and the page
  shows the error the server returns.
- Sign-in still offers Google and an email code only. "Use a password instead" is Supabase's email
  provider, not a third provider.

## Known gaps and caveats

- Root `pnpm install --frozen-lockfile` will fail. The root workspace (`pnpm-workspace.yaml` includes
  `apps/*`) now has a new member, and `pnpm-lock.yaml` was not updated, because the lockfile is
  outside this task's scope. Expected behaviour, not run.
- Context7 was unavailable (monthly quota exceeded) for this session. API shapes were checked against
  the installed packages instead.
