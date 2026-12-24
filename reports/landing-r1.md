# Landing page: performance, round 1 (measuring only)

24 December 2026. STABLE (`wip-nous-removal`), the page served at `/` by `launch/story/serve.mjs` from the built worker. Chromium here with its own build; Safari's engine and Firefox through GitHub. The design stays; this is numbers, causes and the line to change, worst first. Nothing was changed.

## What the page weighs on first load

The hero image, two fonts and one small script, measured from the server:

| File | Bytes |
|---|---|
| HTML | 44,876 |
| `investor-assets/inter.woff2` | 48,256 |
| `investor-assets/display.woff2` | 21,032 |
| `investor-assets/page.js` | 9,017 |
| hero `world-960.avif` (phone) / `world.avif` (desktop) | 9,541 / 25,130 |
| **First view, phone** | **≈ 132,700 (130 KB)** |
| **First view, desktop** | **≈ 148,300 (145 KB)** |

The heavier parts (three.js in `story/world.js`, GSAP, Lenis, `motion.js`) load only after the first paint and only when motion is allowed, so they do not weigh on the first view.

## Lighthouse, three runs each, median

| | Score | First paint | Largest paint | Blocking | Layout shift |
|---|---|---|---|---|---|
| Phone (slow 4G, 4x CPU, Lighthouse's own) | **99** | 663 ms | 987 ms | 118 ms | **0.044** |
| Desktop | **100** | 247 ms | 329 ms | 0 ms | 0.018 |

The page is fast. Two points, worst first:

1. **Phone layout shift 0.044.** Two of three runs showed 0.044, one showed 0. Small, under the 0.1 that Lighthouse calls good, but not zero. Likely the hero or a web font moving the first text as it swaps. Line to look at: the `@font-face` for `display.woff2`/`inter.woff2` (a `size-adjust` or a reserved height for the hero would hold it still), and the hero block in `story/page.js`. Not loss of work; a small jump.
2. **Blocking time 76 to 225 ms on the phone.** The first script and the motion set-up. Within range.

## A slow phone: load (CPU slowed 4x and 6x, slow 4G)

| CPU | First paint | Long tasks | Longest task | Load event |
|---|---|---|---|---|
| 4x | 804 ms | 2 | 97 ms | 5.0 s |
| 6x | 976 ms | 8, 778 ms in all | 262 ms | 5.1 s |

Few long tasks, and the first paint stays under 1 s even at 6x. The 5 s to the load event is the deferred motion and WebGL arriving; the page is already usable before then.

## Frames a second while it scrolls — NOT RELIABLY MEASURED

The page scrolls through a smooth-scroll library (Lenis in `story/motion.js`) that takes the wheel and moves the page itself. A test that scrolls the page by script fights that library, so the per-frame numbers swing from run to run (median 16 to 80 ms for the same page, by warm-up and by whether smooth-scroll was on). I did not get a number I trust for steady scrolling, so I mark it NOT TESTED rather than give a figure that is partly the test's own doing. A real finger drag would be smoother than my script.

One thing is steady across runs: **the first scroll costs one hitch of about 300 to 550 ms.** That is the WebGL shaders compiling and ScrollTrigger measuring the pinned chapters, both on the first move. Line to look at: the pinned-chapter set-up in `story/motion.js` (`size()` and the `ScrollTrigger` pins) and the first WebGL draw in `story/world.js`; compiling the shaders or measuring the pins a moment before the first scroll would hide the hitch. The cross-browser scroll measure is in `launch/app/landing-perf.spec.js`, ready to run in Safari's engine and Firefox; those two are NOT TESTED yet.

## Memory, a hidden tab, reduced motion, no graphics card, 320 px

- **Memory after two minutes on the hero: 3 MB, unchanged from the start.** No leak.
- **Hidden tab: NOT RELIABLY TESTED.** A headless page cannot truly be put in the background here, so I could not watch the browser throttle it. By the code, every animation runs on `requestAnimationFrame` or the GSAP ticker, which the browser slows on its own when a tab is hidden, and the hero's orbit is gated by whether the hero is on screen (`heroVisible` in `story/motion.js`). So it is likely battery-friendly, but I did not see it.
- **Reduced motion: clean.** With the setting on, `motion.js` is never imported and no animation loops; `page.js` reloads the page when the setting changes.
- **No graphics card:** NOT TESTED here (this machine's Chromium has software WebGL only, which is what a card-less phone also uses, so the WebGL hero does draw; a real "no WebGL at all" case is NOT TESTED).
- **320 px:** no sideways scroll, no error.

## NOT TESTED

- Steady scrolling frames a second (the smooth-scroll library makes a script measure unreliable).
- Safari's engine and Firefox: the scroll spec is written and will run on GitHub.
- A real phone, a real slow network, and the hidden-tab battery behaviour on a real device.
- A browser with no WebGL at all.
