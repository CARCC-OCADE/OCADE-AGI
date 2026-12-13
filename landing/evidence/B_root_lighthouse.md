# B root https://ocade.in/ (landing, no cookie)
## Lighthouse 13.8.0
- mobile: Perf 92, A11y 100, BP 100, SEO 100, Agentic 100. FCP 0.8s LCP 0.8s TBT 340ms CLS 0 SI 1.1s
  - FAIL total-blocking-time (0.74) 340ms; max-potential-fid (0.35) 300ms; mainthread-work-breakdown (0) 3.4s (variance-prone; prior /home run TBT 0-40ms)
  - FAIL cache-insight (0.5) 4 KiB: cloudflareinsights beacon.min.js (third-party)
  - FAIL legacy-javascript-insight (0.5) 10 KiB: cloudflareinsights beacon.min.js
  - FAIL network-dependency-tree-insight (0)
- desktop: Perf 100, A11y 100, BP 100, SEO 100, Agentic 100. FCP 0.3 LCP 0.3 TBT 0 CLS 0 SI 0.4
  - FAIL cache-insight, legacy-javascript-insight (same beacon), forced-reflow-insight (0), network-dependency-tree-insight (0)
## axe-core WCAG2.2 AA
- 390px: 0 violations, 1 incomplete, 28 passes
- 1440px: 0 violations, 1 incomplete, 28 passes
