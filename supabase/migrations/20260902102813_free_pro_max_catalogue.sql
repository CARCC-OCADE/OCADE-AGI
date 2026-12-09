-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260902102813
-- name: free_pro_max_catalogue
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_subscriptions
  DROP CONSTRAINT IF EXISTS ocade_subscriptions_plan_id_check;
ALTER TABLE public.ocade_subscriptions
  ADD CONSTRAINT ocade_subscriptions_plan_id_check CHECK (
    plan_id IN (
      'free', 'pro_weekly', 'pro_monthly', 'max_weekly', 'max_monthly',
      'demo', 'trial_2d', 'std_8d', 'month_1m', 'year_1y'
    )
  );

ALTER TABLE public.ocade_payment_events
  DROP CONSTRAINT IF EXISTS ocade_payment_events_plan_id_check;
ALTER TABLE public.ocade_payment_events
  ADD CONSTRAINT ocade_payment_events_plan_id_check CHECK (
    plan_id IN (
      'free', 'pro_weekly', 'pro_monthly', 'max_weekly', 'max_monthly',
      'demo', 'trial_2d', 'std_8d', 'month_1m', 'year_1y'
    )
  );

ALTER TABLE public.ocade_invoices
  DROP CONSTRAINT IF EXISTS ocade_invoices_plan_id_check;
ALTER TABLE public.ocade_invoices
  ADD CONSTRAINT ocade_invoices_plan_id_check CHECK (
    plan_id IN (
      'free', 'pro_weekly', 'pro_monthly', 'max_weekly', 'max_monthly',
      'demo', 'trial_2d', 'std_8d', 'month_1m', 'year_1y'
    )
  );

ALTER TABLE public.ocade_subscriptions
  ADD COLUMN IF NOT EXISTS catalogue_version text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.ocade_payment_events
  ADD COLUMN IF NOT EXISTS catalogue_version text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.ocade_invoices
  ADD COLUMN IF NOT EXISTS catalogue_version text NOT NULL DEFAULT 'legacy';

COMMENT ON COLUMN public.ocade_subscriptions.catalogue_version IS
  'Which price catalogue was in force when this row was written. ''legacy'' means it predates versioning.';
COMMENT ON COLUMN public.ocade_payment_events.catalogue_version IS
  'Which price catalogue was in force when this event was applied. ''legacy'' means it predates versioning.';
COMMENT ON COLUMN public.ocade_invoices.catalogue_version IS
  'Which price catalogue this invoice was priced under. ''legacy'' means it predates versioning.';