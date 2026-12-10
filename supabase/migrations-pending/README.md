# Pending migrations

SQL files here are NOT applied to production. They wait for an owner decision (see docs/user-actions.md).

- Order: filename order (timestamp prefix). Every `X.sql` has an `X.down.sql`.
- Never apply to the production project from a coding session. Apply to a scratch database first.
- Scratch run: build `supabase/functions-pending/ocade-account-delete/local-platform-stub.sql`, then
  `supabase/migrations/*.sql`, then these files (skip `*.down.sql`), then the tests in `supabase/tests-local/`.
- `verify/` holds read-only verification SQL for the model registry migration.
- Free plan size limits: docs/supabase-free-plan-headroom.md.
