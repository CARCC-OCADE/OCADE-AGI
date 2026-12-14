# Handoff: phone/PC, Remote PC, iPhone, Android bubble, offline chat

Branch `claude/vibrant-galileo-jk5wtw` (PR CARCC-OCADE/OCADE-AGI#24). All feature code is in one commit.
Delete this file before merging.

## Already done
- N1 detection + per-device menus: `launch/app/detect.js`, `app.js`, `page.mjs`. Desktop-site mode was verified locally.
- N2 Remote PC from phone: `app.js` (devices/tasks split by platform).
- N3 iPhone through the Companion: `apps/companion/ocade_companion/iphone.py`, `--iphone` flag. The unit test passes.
- N4 Android bubble app: `apps/android` (the APK builds locally). `ci-e2e.sh` / `ci_task.py` cover the emulator.
- N5 offline chat:
  - `launch/app/{offline.js,dl-worker.js,sw.js,offline-manifest.json}` and `routes.mjs` /offline/*;
  - R2 binding `MODELS` in `scripts/deploy_portal.py`.
- N6 app redesign: `app.css` / `page.mjs`. The landing page keeps its existing look.
- Cloud tests: `.github/workflows/ocade-cloud-e2e.yml` (web ×4 rows, android emulator, iphone simulator) and `launch/cloud/*.spec.js`.
- APK publishing: an android job in `companion-installers.yml`.

## What the next session should do, in order
1. **Deploy, if not already live.** Check that `curl https://ocade.in/investor-assets/release.txt` equals the branch HEAD sha.
   - Supabase function: multipart POST of `supabase/functions/ocade-app/index.ts` to `https://api.supabase.com/v1/projects/sazhgaisyhkdbrooycdv/functions/deploy?slug=ocade-app`. The proxy injects auth.
   - Site:
     - run `cd launch && RELEASE_SHA=$(git rev-parse HEAD) node build.mjs`;
     - then run `cd scripts && python3 deploy_portal.py ../launch/dist/worker.mjs --publishable-key <sb_publishable key from the Supabase api-keys endpoint> --namespace ocade-docs-static=015457481bfe4f83b746091a7602babe --namespace ocade-desktop-web-static=ba0195cb2ce34b30b9429e996c78afdf`.
   - Spot-check: `/offline/manifest` returns 200, `/offline/model/x` returns 401, and `release.txt` returns the sha.
   - Then re-run the `OCADE cloud E2E` workflow with workflow_dispatch.
2. **Read the `OCADE cloud E2E` results and fix real failures.** It is the source of truth; the user said not to trust the other CI. Likely weak spots:
   - WebKit offline: wllama compat wasm / OPFS in a worker;
   - Android: whether the accessibility service gets enabled by `settings put`;
   - iPhone: WDA build time and the simulator name lookup;
   - the edge cache in `serveModelRange`.
   - If phone detection fails on macOS WebKit, limit the device cases to Chromium; don't change `detectDevice`.
3. **Then fix the old CI failures.** Each one is a real fix: never skip a test, and never use `--no-verify`.
   - rebrand tests
   - release/canary threading
   - web SessionsPage
   - apps/shared
   - desktop before-pack win32
   - Prebuilt TUI
   - p5js export-frames, which may already be fixed
4. **Merge to main.** The secret scan blocks this until the owner deletes the stale branches `claude/admiring-mccarthy-sep7hm`, `claude/cool-carson-2yhcaz`, `claude/dazzling-euler-py17ip` and `claude/nifty-meitner-6te08f`. Ask the owner to delete them, then re-run Security. Do not add ignore files.
5. **After the merge,** redeploy the site from main so `release.txt` = the main sha.

## Known follow-ups
- The release APK is signed with the runner's throwaway debug key, so it can't update in place. It needs a real keystore kept as a repository secret.
- The release APK never accepts `ci_token` from intents; only the debug build does. Keep it that way.
