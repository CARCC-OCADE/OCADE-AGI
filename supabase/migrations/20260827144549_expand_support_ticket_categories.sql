-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260827144549
-- name: expand_support_ticket_categories
-- ---- BEGIN STATEMENTS ----
BEGIN;

ALTER TABLE public.ocade_support_tickets
  DROP CONSTRAINT IF EXISTS ocade_support_tickets_category_check;

ALTER TABLE public.ocade_support_tickets
  ADD CONSTRAINT ocade_support_tickets_category_check
  CHECK (
    category IN (
      'account',
      'billing',
      'technical',
      'privacy',
      'security',
      'feedback',
      'legal',
      'investor',
      'partnership'
    )
  );

COMMENT ON COLUMN public.ocade_support_tickets.category IS
  'Support routing category, including privacy/legal requests and investor or strategic-partnership enquiries.';

COMMIT;