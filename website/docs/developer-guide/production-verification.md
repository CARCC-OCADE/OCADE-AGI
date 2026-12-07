---
title: Production endpoint verification
---

`just production-smoke` checks the existing `ocade.in` landing page, HTTPS redirect,
`www` route, public OAuth client metadata, refusal of unsigned device exchanges
and the production Supabase REST key boundary. It uses no account, device,
provider or service-role credentials and changes no customer records.

The same bounded checks run in GitHub Actions on verified-main pushes, relevant
pull requests, manual dispatch and a daily monitoring schedule. Receipts retain
only endpoint names, URLs, status codes, timings and enumerated failure reasons.
They never copy response bodies. Redirects are inspected without being followed.

These checks establish public HTTP behavior only. Registration, real OAuth,
customer isolation, billing, Companion pairing, signed installation and actual
website-to-computer execution require their own independent acceptance evidence.
A passing endpoint smoke is not production readiness.
