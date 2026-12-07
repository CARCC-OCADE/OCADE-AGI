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
