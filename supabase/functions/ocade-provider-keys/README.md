# Provider key internal preview

This JWT-protected API is restricted to database-recognized owners and server-authorized
production test accounts until a dedicated valid customer-key journey is verified.
Ordinary customers cannot enable the preview through user_metadata.

GET returns masked status, POST validates a supplied Gemini key against the pinned Google
model before storing it in encrypted Supabase Vault, and DELETE revokes it. A POST without an
`action` saves; a save refuses any provider other than Gemini because the stored row holds one
key that the intelligence function reads as a Gemini key.

POST `{"action":"test","provider":"google"|"openai_compatible","key":...,"baseUrl"?,"model"?}`
checks a candidate and stores nothing. POST `{"action":"test-saved"}` checks the stored key
the gateway uses. Both return `{"result": ...}` with one category: `valid`, `invalid`, `quota`,
`unavailable`, `unreachable`, `model_unavailable`, `endpoint_not_found`, `endpoint_refused` or
`not_configured`. No response or error carries the key or provider text.

Compatible endpoints must be `https`, name a public host (no IP literal, no single-label or
`.local`/`.internal` name), carry no credentials or query, and never follow a redirect. Persisting
a provider, model or endpoint needs a migration and an intelligence-side change, so it is not stored yet. All operations
bind the verified caller's account; there is no client-selectable owner ID. Keys are never
returned, stored in browser storage, logged, or silently replaced with company credentials.

The production intelligence endpoint selects an account key per request and fails closed
if selection fails. Without a configured customer key it retains the existing company
provider configuration. Key-local failover never changes a customer's key to a company key.

Tests cover tenant binding, validation/refusal, origin and authentication boundaries,
masked responses, revocation, empty PostgREST responses and no corporate fallback.
Database tests cover encryption, RLS, replacement and secret deletion with rolled-back
synthetic data. A valid customer BYOK journey and customer settings UI remain unfinished.
