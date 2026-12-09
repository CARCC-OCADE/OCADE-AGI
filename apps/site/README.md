# OCADE site

## Decision: session persistence in localStorage

The site keeps the Supabase session in `localStorage` (`persistSession: true` in
`src/lib/supabase.ts`). This is the supabase-js default for a single-page app, and it is
accepted as the site's session model. A token in `localStorage` is readable by any script
running on the origin, so the mitigations are the strict production CSP (`script-src 'self'`,
no inline script, no `eval`) and the `_headers` file. Moving the session to an httpOnly cookie
would need a server or edge component the static host does not provide. Revisit this if the
site ever runs third-party scripts or takes content it does not control.

## Commands

- `npx --yes pnpm@12.15.0 install --ignore-workspace` installs dependencies.
- `pnpm run build` typechecks and builds `dist/`.
- `pnpm run test` runs the unit and build-output tests.
- `pnpm run test:e2e` runs the Playwright smoke tests against the production build.
