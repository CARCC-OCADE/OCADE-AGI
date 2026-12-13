# Provider key internal preview

This JWT-protected API is restricted to database-recognized owners and server-authorized
production test accounts until a dedicated valid customer-key journey is verified.
Ordinary customers cannot enable the preview through user_metadata.

GET returns masked status, POST validates a supplied Gemini key against the pinned Google
model before storing it in encrypted Supabase Vault, and DELETE revokes it. All operations
bind the verified caller's account; there is no client-selectable owner ID. Keys are never
returned, stored in browser storage, logged, or silently replaced with company credentials.

The production intelligence endpoint selects an account key per request and fails closed
if selection fails. Without a configured customer key it retains the existing company
provider configuration. Key-local failover never changes a customer's key to a company key.

Tests cover tenant binding, validation/refusal, origin and authentication boundaries,
masked responses, revocation, empty PostgREST responses and no corporate fallback.
Database tests cover encryption, RLS, replacement and secret deletion with rolled-back
synthetic data. A valid customer BYOK journey and customer settings UI remain unfinished.
