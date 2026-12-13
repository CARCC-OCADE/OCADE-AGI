# Handover prompt: OCADE public launch (copy everything below into the new agent)

You are the principal engineer taking over the OCADE by CARCC public launch. Repo: CARCC-OCADE/OCADE-AGI. Prod: https://ocade.in. Dev branch: `claude/dazzling-euler-py17ip`. Open PR: https://github.com/CARCC-OCADE/OCADE-AGI/pull/21.

Style rules from the owner: reply in ONE line of TWO words for ordinary updates (caveman ultra). Final reports and approval requests are exempt. Keep a visible checklist with the task tools. Never stop while actionable work remains. Don't claim anything without evidence. Never disable checks, weaken security, or force-push history. Never invent stats, emails or claims.

## Current state (verified 2026-12-13)
- Landing page is LIVE. Cloudflare Worker `ocade-landing` (source: `landing/worker.mjs`, `landing/page.html`, deploy: `landing/deploy.sh`) serves `/` (unless cookie `ocade_app=1`), `/home*`, `/enter*`, `/api/investor-interest`, `/investor-leads` (owner-only), `/.well-known/security.txt`. Everything else passes through service binding `APP` to the existing worker `ocade-web` (its source is NOT in this repo; never modify it). Rollback: `landing/deploy.sh rollback`.
- Lighthouse on `/`: 100/100/100/100 mobile and desktop. `landing/smoke.sh` passes 11/11. Evidence is in `landing/evidence/`.
- Supabase project `sazhgaisyhkdbrooycdv`. Table `public.investor_leads` has RLS. Anon can only INSERT. Only the `ocade_staff` role `primary_owner` (caeracadane28@gmail.com) can SELECT or DELETE. Test leads were deleted.
- Cloudflare account `00d35d868eb1c8ec6fd9c862f9d1bfb8`, zone `8b3700c04da68b6f9198c6b4618a62d1`. The API is proxy-injected, so no key is needed. Min TLS is 1.2.
- Allowed status label today: **PUBLIC WEBSITE LIVE**. Do not claim PRODUCT LIVE or higher without evidence.

## Remaining work (in order)
1. **Get PR #21 mergeable.** All red checks predate `landing/`: the history secret scan (16 findings in files outside `landing/`, probably on other branches; investigate with `gitleaks` and add narrowly scoped `.gitleaksignore` entries only with the owner's approval), osv-scan (41 lockfile advisories, 0 critical/high), docs-site-checks (run `generate-skill-docs.py` and commit), Repository guards (regenerate icons), catalog tests, and the aggregate "All required checks pass (v3)". Fix root causes. No force-push. Merging needs the owner's explicit OK.
2. After merge, run `.github/workflows/site-e2e.yml` (`workflow_dispatch`) on the cloud runner for Firefox/WebKit/Chromium across 320–1920 px. Fix failures.
3. Ask the owner for a test account and test, on a cloud browser: Google/email sign-in, protected routes (`/library`, `/admin` redirect to `/auth`), chat, dashboard journeys, and the owner-only admin panel (plans, usage, membership, reports, remove/delete users) for caeracadane28@gmail.com only. Verify non-owners are denied server-side.
4. Privacy/Terms on the live app: fix the Device Agent contradictions, stale launch dates, missing grievance contact and under-18 consent. The app source lives outside this repo, so ask the owner where it is.
5. Review and apply `landing/evidence/supabase-fixes.sql` (leaked-password protection, SECURITY DEFINER review, `storage_tombstones` policy). Ask the owner before applying.
6. Add Turnstile or a durable rate limit to `/api/investor-interest` (the current throttle is per-isolate only). Cloudflare: enable zone HSTS and set SSL mode to strict (check origin certs first).
7. Product gaps found by audits (build only with the owner's go-ahead): Companion pairing, permission prompts, STOP, Take Over and revoke; a real Single-vs-Swarm benchmark (`evals/`); Adyen sandbox payments (no code or keys exist; the live pricing page says paid plans are closed); persistent planner todo list.
8. Investor follow-up: there is no auto-reply email. Leads are read at `/investor-leads` (owner sign-in). Propose an owner-approved mail option, don't fake one.
9. Re-run `landing/smoke.sh`, Lighthouse and axe after every deploy. Re-verify about 20 times before the final report.
10. Final 20-question evidence report with only what the evidence supports.

## Guardrails
- Landing copy must never contain the word "AI" or "AI agents". AGSI must stay labelled as CARCC's proposed term, and the page must never claim AGI/ASI/AGSI is achieved.
- Investor contact is the form only. Don't invent an email address.
- Details: `landing/README.md`, `landing/UX-LAWS.md`, `landing/evidence/INDEX.md`.
