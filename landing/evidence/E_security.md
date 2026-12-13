# E Security review: landing worker (read-only, benign tests)
No valid email submitted. Anon key probes: SELECT/DELETE/PATCH on investor_leads -> 401 (RLS/grants OK).

## Findings
1. MEDIUM - POST /api/investor-interest: no rate limit / abuse control. Honeypot only; unauthenticated writes via anon key to Supabase. Spam fills table, can make owner leads page unusable. Fix: Cloudflare rate-limit rule or Turnstile; cap per-IP; enforce unique(email) + length check at DB.
2. LOW - Unhandled exception: `body.website` throws on JSON `null`/non-object (worker.mjs investorInterest). Live returned 400 (edge masked) but source can 1101. Fix: `if (!body || typeof body !== "object") return 400`.
3. LOW - Honeypot returns 204 when `body.website` truthy: fine, but also any non-string email reaches 400 only. OK. Supabase 5xx/other -> 502 empty body: no disclosure (good).
4. LOW - CSP on /investor-leads lacks `form-action 'none'`, `img-src`/`object-src` (default-src none covers). Add `form-action 'none'`; add `upgrade-insecure-requests`, HSTS header (missing on leads page; Cloudflare edge may add). Page lacks HSTS in live headers.
5. LOW - Owner JWT read from localStorage (Supabase key) by leads page: any XSS on ocade.in origin (the main app shares origin, its CSP has 'unsafe-inline' script-src) steals owner session and can read/delete leads. Fix: serve leads admin on separate origin, or move to server-side authed route; drop 'unsafe-inline' in app CSP.
6. LOW - Delete button has no confirm; id interpolated in URL is from DB uuid (not attacker controlled beyond row id). Add confirm. 
7. INFO - Stored XSS via emails: NOT vulnerable. Rendered with textContent; EMAIL_RE permits `<script>@x.y`-style local parts but only inserted as text; CSP hash-only script blocks injection anyway.
8. INFO - Open redirect: none. /enter Location is fixed "/"; ?next ignored. `//evil.com` -> 308 to https://ocade.in/evil.com (same host, app worker). www and http redirect to canonical host.
9. INFO - CORS: no ACAO headers on POST/OPTIONS; cross-origin browser POST w/ JSON blocked by preflight (OPTIONS goes to app worker -> 404). Simple form-encoded POST gets 415 (CSRF-style submits can't spam from browsers w/o preflight; curl can).
10. INFO - Cookie ocade_app=1: Secure, SameSite=Lax, Path=/, 1y; no HttpOnly (non-sensitive routing flag, acceptable; document it is not auth). GET /enter sets cookie (state change on GET, benign; Lax allows top-level nav).
11. INFO - Route patterns are exact: `/home?x=`, `/enter?x=` do NOT match worker routes and fall to app 404 (not a vuln; functional wart). Add `/*` or query wildcard patterns if needed. Landing page and app have different CSP/headers: expected.
12. INFO - HEAD handled on /home, /, /enter, /investor-leads, security.txt. OPTIONS/POST on /home and /investor-leads fall to app (404/405), no error disclosure. Verbose stack traces: none seen.
13. INFO - deploy.sh: no secrets embedded; account/zone IDs are non-secret. `rollback` uses `curl -fsS` without auth header (relies on proxy injection); `deploy` route POST ignores failures (set -e not hit, curl -sS) - minor. Fix: check success explicitly.
14. INFO - Hardcoded Supabase publishable key: intended public; safe only while RLS holds (verified for anon).
15. INFO - page.html: only hrefs are internal/anchors, no inline handlers (script-src-attr none), no third-party JS except CF beacon; canonical points to / while served at /home (SEO only).

## Priority fixes
Rate limit/Turnstile (1); null-body guard (2); isolate admin leads origin (5); add form-action/HSTS to leads CSP (4).
