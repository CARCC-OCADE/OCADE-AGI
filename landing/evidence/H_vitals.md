# H_vitals: ocade.in Core Web Vitals (LAB DATA)

Lab data, not field. Chrome 158 headless, CPU 4x throttle, no network throttle, 5 runs each, medians. Desktop 1350x900; mobile = Pixel 7 emulation (touch). Production URL https://ocade.in/.

INP-proxy = max PerformanceEventTiming duration (threshold 16ms) over menu click/tap, nav click, and 12 mouse moves over `.tilt` card. Canvas = `#fx` rAF frame deltas, 115 frames after load+2.5s.

| Metric | Desktop median | Mobile median |
|---|---|---|
| LCP | 412.0 ms | 308.0 ms |
| CLS | 0.0 | 0.0 |
| INP-proxy (max event) | 48.0 ms | 72.0 ms |
| Long task count | 1.0 | 1.0 |
| Long task total | 112.0 ms | 71.0 ms |
| Longest long task | 112.0 ms | 71.0 ms |
| Frame time median | 16.7 ms | 16.7 ms |
| Frame time p95 | 16.8 ms | 16.7 ms |
| Frame time max | 16.8 ms | 16.8 ms |

Raw per-run: /tmp/claude-0/s/615437903127/scratchpad/res.json

Caveats: headless software rendering; frame time includes whole page rAF cadence (vsync-capped ~16.7ms); canvas cost not isolated from other page work.