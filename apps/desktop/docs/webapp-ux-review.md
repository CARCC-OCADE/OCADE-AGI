# Webapp UX review: 30 laws, applied

Scope: the browser-hosted Desktop (Webapp), first at `ocade.in/home/desktop/` and then on a local
`ocade webapp`. This page records what was checked against each law, what changed, and what is still
open. Evidence: a Playwright crawl of 16 app routes and 22 Settings tabs against a live `ocade webapp`
gateway, plus the hosted page emulated with every `/api/*` answering 503.

## What changed

| Change | Where | Laws |
|---|---|---|
| A tab with no OCADE behind it gets one connect view (3 numbered steps, copy button for `ocade webapp`, one full-width **Try again**) instead of "OCADE couldn't start" with raw `503: {...}` JSON and an **Open logs** button a browser cannot use | `components/webapp-connect-overlay.tsx`, `use-gateway-boot.ts` | Tesler, Hick, Fitts, Von Restorff, Chunking, Miller, Mental model, Peak-end |
| Error toasts for an unreachable gateway are held until boot reaches one, so N loaders no longer stack "Failed to load …" / "Show 4 more notifications" over that view | `store/notifications.ts` | Cognitive load, Selective attention, Prägnanz |
| Settings load failure says what happened and what to do next; Retry grows from `sm` to a 44px target | `settings/config-settings.tsx` | Postel, Fitts, Working memory |
| The Model page's **Apply** (the page's one commit action) uses the default button size | `settings/model-settings.tsx` | Fitts, Serial position |
| Every old entry point (`/?new=true`, `/chat`, `/settings`, `/new`, `/app`, `/desktop`) lands on the Webapp; `/home/desktop` gains its trailing slash | `ocade-landing` Worker (deployed outside this repo) | Jakob, Mental model |
| "OCADE' background service" possessive typo fixed in boot copy | `i18n/en_boot.ts`, `i18n/en.ts` | Aesthetic–usability |

## Checklist

1. **Aesthetic–usability.** Connect view uses the shell's card, type scale and tokens; no raw JSON shown. Done.
2. **Choice overload.** Connect view offers one action and one link. Done.
3. **Chunking.** Setup is three numbered steps in one region. Done.
4. **Cognitive bias.** Copy says "not reachable from here yet", not "failed", so the default reading is "set up", not "broken". Done.
5. **Cognitive load.** Duplicate toasts removed; one explanation. Done.
6. **Doherty threshold.** Connect view appears ~4.5 s after load on the hosted page (boot retries first). Open: the retry window is shared with real gateway restarts, so it was not shortened.
7. **Fitts.** Try again is full width and 44px; Settings Retry 44px; Apply default size. Done.
8. **Flow.** The view is not dismissable into a shell where every panel errors. Done.
9. **Goal-gradient.** Steps are numbered so progress is visible. Done.
10. **Hick.** One primary decision per screen on the failure paths touched. Done.
11. **Jakob.** Numbered setup list, copy-command button, legacy URLs redirect. Done.
12. **Common region.** Steps share one tinted region; the command sits in its own inset. Done.
13. **Proximity.** Command and copy button are adjacent inside step 2. Done.
14. **Prägnanz.** No icons, banners or logs on the connect view beyond what it needs. Done.
15. **Similarity.** Step markers share one shape and size. Done.
16. **Uniform connectedness.** Command and copy button share one container. Done.
17. **Mental model.** The page explains that OCADE runs on the user's machine and this page is its interface. Done.
18. **Miller.** Three steps. Done.
19. **Occam.** Reuses `BootFailureModal`, `Button`, `CopyButton`; no new state. Done.
20. **Paradox of the active user.** The command is copyable; no reading needed beyond three lines. Done.
21. **Pareto.** Fixes target the screens in the reports: Settings, Plugins & skills, Routines, startup. Done.
22. **Parkinson.** Nothing asks the user to wait without a stated outcome. Done.
23. **Peak-end.** The failure path ends on a clear next action instead of an error code. Done.
24. **Postel.** Any proxy status (502/503/504), dropped request or timeout is read as "unreachable" (`isGatewayUnreachableError`). Done.
25. **Selective attention.** The primary button is the only filled control. Done.
26. **Serial position.** The title states the goal first; the action is last. Done.
27. **Tesler.** The app classifies the failure, the user does not read status codes. Done.
28. **Von Restorff.** One accent-filled button per failure view. Done.
29. **Working memory.** The command is on screen and copyable at the step that needs it. Done.
30. **Zeigarnik.** Numbered, incomplete steps invite finishing setup. Done.

## Route audit

All 16 app routes and 22 Settings tabs render against a live gateway with no failure copy. Legacy
tabs `web-access` and `connections` resolve to `gateway`; an unknown route falls back to `/`.

## Open

- The Capabilities catalog fetches `https://carcc.github.io/ocade/docs/api/{plugins,skills}.json`,
  which answers 404: the docs site is not published there. "Could not load the catalog" persists until
  the site is deployed or the catalog moves to a live host.
- A whole-app visual redesign is not in this change; it was scoped to the failing and most-used paths.
