# Account usage and key settings

This narrow Cloudflare surface uses the existing production Supabase account/session and
percentage usage RPC. Authentication, key validation and encrypted storage requests travel
directly to Supabase. The Worker contains public assets and publishable configuration only.
BYOK remains restricted server-side to owners and authorized test accounts until a dedicated
valid-key customer journey is accepted. The root customer application remains on ocade-web.

Run `pnpm --dir apps/account-portal check` and `pnpm --dir apps/account-portal build`.
Deploy the generated Worker with only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY plain-text
bindings. Never bind a service role or Gemini key. Route only ocade.in/account/* and disable
workers.dev/previews. No storage binding, especially R2, is needed.

The portal also lists the account's paired computers (`ocade_my_computers`) and can revoke one (`ocade_revoke_my_computer`), and, for owners only, edits staff usage limits (`ocade_owner_staff_limits` / `ocade_set_staff_usage_limits`). Every RPC authenticates the caller in the database; the Worker holds no service credential.
