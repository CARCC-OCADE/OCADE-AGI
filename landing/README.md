# landing/

Public marketing front for ocade.in, shipped as the Cloudflare Worker `ocade-landing`. It sits in front of the existing app Worker `ocade-web` and does not modify it.

| File | Role |
|---|---|
| `worker.mjs` | Worker: routing, security headers and CSP, investor-interest endpoint, leads page |
| `page.html` | The landing page, imported as a text module |
| `deploy.sh` | `deploy` (default) and `rollback` |
| `smoke.sh` | Production smoke test (11 checks) |
| `e2e/` | Playwright spec and config |
| `UX-LAWS.md` | UX rules for the page |
| `evidence/` | Audit and verification evidence, see `evidence/INDEX.md` |

## Routing with ocade-web

`ocade-landing` is bound to `ocade-web` through a service binding named `APP`.

- `/home` always serves the landing page.
- `/` serves the landing page unless the visitor has the cookie `ocade_app=1`. With the cookie, `/` is passed to `ocade-web`. The `/` response carries `Vary: cookie`.
- `/enter` (GET/HEAD) is the "Continue with OCADE" action. It answers 302 to `/` and sets `ocade_app=1; Path=/; Max-Age=31536000; Secure; SameSite=Lax`, so the visitor lands in the app from then on.
- Every other path on the routes below passes through to `ocade-web` unchanged.
- `www.ocade.in` is redirected 301 to `ocade.in`.
- `/.well-known/security.txt` is served by this Worker.

Zone routes owned by `ocade-landing` (7): `ocade.in/`, `ocade.in/home`, `ocade.in/enter`, `ocade.in/api/investor-interest`, `ocade.in/investor-leads`, `ocade.in/.well-known/security.txt`, `www.ocade.in/`. The broad `ocade.in/*` and `www/*` routes stay on `ocade-web`, so removing the landing routes falls back to the app.

## Deploy

```
landing/deploy.sh          # same as: landing/deploy.sh deploy
```

It uploads `worker.mjs` and `page.html` with the `APP` service binding, then creates the 7 routes. A 409 on a route means it already exists, so redeploys are idempotent. Cloudflare credentials come from the environment proxy; the script reads none. After deploying, run the smoke test.

## Rollback

```
landing/deploy.sh rollback
```

Deletes every zone route whose script is `ocade-landing`. `ocade-web` and its routes are not touched, so ocade.in keeps serving the app. The Worker script itself is left in place. Rollback has not been executed in production (see `evidence/C10.md`).

## Investor leads and Supabase RLS

- The landing form POSTs `{email}` to `/api/investor-interest`. The Worker validates it (honeypot field `website` gets a silent 204, bad or over-254-char email gets 400) and inserts into `public.investor_leads` in Supabase project `sazhgaisyhkdbrooycdv` using the publishable (anon) key. A duplicate email (409) is reported to the visitor as success. Other upstream failures return 502.
- RLS is on for `investor_leads`. The public insert policy `investor_leads_public_insert` allows anon and authenticated INSERT with `WITH CHECK (true)`. Anon cannot read: a REST read with the anon key returns 401, which the smoke test asserts. Reading and deleting leads works only for the owner account.
- `/investor-leads` is the leads page. It is served with `X-Robots-Tag: noindex`, a CSP pinned to a hash of its one inline script, and no data in the HTML. In the browser it takes the owner's Supabase session token from the OCADE sign-in (`localStorage` key `sb-sazhgaisyhkdbrooycdv-auth-token`), lists email and received time, and offers a Delete button per row. Without a session it asks you to sign in with the owner account first. A signed-in non-owner sees "No leads yet (or this account is not the owner)".
- The Supabase audit (`evidence/C09.md`) flags the open insert policy as MEDIUM (spam vector). Suggested fixes: a size check, or insert only through a service-role edge function with a captcha.

## Smoke test

```
landing/smoke.sh [base-url]     # default https://ocade.in
```

Prints PASS or FAIL per check and exits non-zero on any failure. Checks: `/home` 200, `/` 200, `/enter` 302, security.txt 200, `/privacy` 200, `/terms` 200, bad email POST 400, leads page noindex, no standalone word "AI" on `/home`, anonymous read of `investor_leads` denied (401), `http://` redirects 301. The recorded 20-run repeat is `evidence/smoke-x20.log`.

## Known limits

- The app's robots.txt disallows `/home`, so search engines cannot crawl the landing page. Lighthouse reports `is-crawlable` failing and SEO 66 (`evidence/C05_C06.md`). Fixing it means changing robots handling in the app or serving `/robots.txt` from this Worker.
- The reply to an investor is not automated. A submission only stores the email; someone must read `/investor-leads` and write back by hand.
- Test leads are not cleaned up automatically. Delete them from `/investor-leads` as the owner after any smoke or manual test that submits a valid email. The smoke test itself submits only an invalid email, so it creates no row.
- Zone settings noted in `evidence/C10.md`: SSL mode is `full` (not strict), minimum TLS is 1.0, zone HSTS is off (the Worker sends HSTS itself).
- Lead storage has no rate limiting beyond the honeypot.
