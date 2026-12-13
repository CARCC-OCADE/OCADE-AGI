# Evidence index

| File | Meaning |
|---|---|
| `C05_C06.md` | Lighthouse (mobile and desktop: Performance 100, A11y 98, SEO 66, `is-crawlable` fails) and axe-core WCAG 2.2 AA (0 violations at 390px and 1440px) for ocade.in/home |
| `C09.md` | Read-only Supabase audit of project sazhgaisyhkdbrooycdv: no critical or high findings; MEDIUM leaked-password protection off and open `investor_leads` insert; LOW SECURITY DEFINER RPC exposure; unused-index notes |
| `C10.md` | Read-only Cloudflare verification: 11 routes, 4 Workers, DNS, SSL full not strict, TLS 1.0 minimum, HSTS, R2 buckets, and how rollback behaves (not executed) |
| `C11_C13.md` | Anonymous crawl of ocade.in pages (status, redirects, console errors; protected routes redirect to `/auth`) plus numbered Privacy and Terms inconsistencies |
| `C14.md` | Code audit of run_agent.py, agent/, tools/: no simulated success paths; verdicts on model integration, planning (partial), cancellation and failure recovery |
| `C15.md` | Audit of the desktop tray companion: tray only partial; pairing, permission grant, STOP, Take Over and Revoke missing; uninstall partial |
| `C16.md` | Finding that no Single-vs-Swarm benchmark exists; lists the nearest eval harnesses and how to run them |
| `C17.md` | Payments audit: no payment or entitlement code in the repo; live pricing page says paid plans are not open and nothing is charged |
| `smoke-x20.log` | 20 consecutive runs of `landing/smoke.sh` against production, each recorded as exit 0 with 11/11 checks passing |
