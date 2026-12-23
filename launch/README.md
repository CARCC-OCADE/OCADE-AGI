# OCADE web release

The public site uses the BUNDLE KV binding for the desktop app, APP for the existing OAuth and admin service, and DOCS for the packed English Docusaurus build. The dedicated account and OAuth metadata routes take precedence. Only the two wildcard routes are needed for the site. Keep a copy of the previous route map until after a successful sign-in and backup. The standalone Supabase portal described below is a separate deployment mode.

## Database and authentication

1. Export all rows and headers from public.investor_leads into restricted storage. Record the count, verify the file and keep it outside Git. The migration also takes a locked snapshot in the private schema.
2. Apply supabase/migrations/20261214090000_ocade_portal.sql in one transaction on the existing OCADE project. It requires exactly one primary_owner. Membership is separate from legacy staff permissions.
3. In Supabase Google Auth use the provider credentials from the owner. Set site URL https://ocade.in and allow https://ocade.in/auth/callback without removing existing redirects. Register the Supabase Auth callback with Google. Check that the owner has a confirmed Google identity.
4. Deploy supabase/functions/ocade-portal/index.ts as ocade-portal. Its public form and settings endpoints require function-level routing with gateway JWT verification off. The function validates protected requests with Auth and checks OAuth and database membership. Never turn off verification on other functions. Check that OCADE_ALLOWED_ORIGINS on ocade-intelligence includes https://ocade.in. Keep Gemini credentials there.
5. Configure RESEND_API_KEY and PORTAL_FROM in the Edge Function secret store for outbound mail. The sender domain must be verified. Staff invitations are email-bound access grants. Send the admin link separately. No invitation emails go out automatically.

## Hosted rollout

After merge, use the CI dispatch on main and run the Desktop Companion native gateway workflow. The desktop test uses the built Electron app with a scripted model and real gateway, approval and driver. It does not prove installation via a signed package.

On an ubuntu-latest deployment runner use the portal artifact and Docusaurus build for the same main SHA. Configure CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN through protected deployment settings. Never use a service key as the publishable key.

```sh
python launch/pack_docs.py
python scripts/deploy_portal.py launch/dist/worker.mjs --packs docs-packs
```

Verify /docs/, a docs 404, /login, Google callback and sign-out, /chat, /contact, /admin, investor visibility. Test non-members, read-only and revoked users. Check quota rejection, role changes, email logs and the audit trail with dedicated fixtures. Compare existing desktop and OAuth journeys before and after. 

For signed downloads dispatch bootstrap-installer-build.yml on main with ref and pin_commit set to the exact main SHA, pin_branch main and publish true. It needs the existing release-signing environment with Apple, Azure and R2 credentials. Verify the signatures and complete a clean install on both hosts. The upload job verifies bytes at https://releases.ocade.in/installers/COMMIT_SHA/ for Ocade-Setup.exe, Ocade-Setup.dmg and SHA256SUMS.

The web quota defaults to 50 attempts per UTC day, five per minute, in addition to commercial permits. Failed provider requests can count as attempts. Dashboard lists for mail, leads, staff and audit show at most 500 recent records. CSV exports the displayed lead set. Use a database export for backups.

## Investor story

The root document has no authentication dependency. Its stylesheet is inlined; scripts and original artwork load from /investor-assets/ with content-hashed URLs cached for a year. The Worker embeds the artwork (AVIF and WebP, full size and 960 px), the social JPEG, the icons generated from brand/mark.svg and the Latin subsets of Inter, JetBrains Mono, Instrument Serif and Caveat with their licences (all SIL Open Font License). Investor and careers links open Gmail compose in a new tab, with a mailto alternative. The contact addresses (invest@, careers@, legal@, privacy@ and hello@ocade.in) and company details live in config.mjs: change them there and rebuild.

The waitlist under the hero posts to /api/waitlist, and the Worker records page views without cookies or IP addresses (site-api.mjs). Both call SECURITY DEFINER functions from supabase/migrations/20261220090000_ocade_waitlist_visits.sql with the publishable key; the tables are closed by row-level security. Apply that migration before deploying. Read visits in the ocade_visits_daily view in the Supabase dashboard. The legal pages (/terms, /privacy, /cookies, /acceptable-use, /disclaimer) are in story/legal-pages.mjs and need a lawyer's review before launch.

The landing page (`story/`) draws its 3D world in `world.js`, the hero and studio artwork in `space.js`, scroll scenes in `motion.js`, and auto-scroll in `tour.js`. three.js loads after the first paint, is skipped for reduced motion, data saver and low-end devices, and lowers its resolution when frames run slow.

The portal job in CI runs the built Worker on loopback. The investor-story-evidence artifact contains viewport captures and the mobile Lighthouse report. The desktop and touch viewport checks are browser simulations. Check frame pacing separately on physical devices before claiming 60 fps. Short viewports allow long chapters to scroll naturally so content remains reachable.

## Desktop availability

The next launch blocker is an authenticated hosted gateway. Keep HOSTED_GATEWAY_READY unset until a real API and WebSocket service is connected and tested. Requests under /home/desktop/ currently redirect to the update dialog. The desktop KV is retained.
