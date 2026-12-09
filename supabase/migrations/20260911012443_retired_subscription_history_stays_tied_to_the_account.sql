-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260911012443
-- name: retired_subscription_history_stays_tied_to_the_account
-- ---- BEGIN STATEMENTS ----
-- The archived subscription history is the customer's history: it is exported
-- with their billing records and reached by account deletion, exactly as the
-- retired table it came from was. A user_id referencing nothing would be an id
-- the export cannot join.
ALTER TABLE public.ocade_retired_subscriptions
  DROP CONSTRAINT IF EXISTS ocade_retired_subscriptions_user_id_fkey;
ALTER TABLE public.ocade_retired_subscriptions
  ADD CONSTRAINT ocade_retired_subscriptions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;