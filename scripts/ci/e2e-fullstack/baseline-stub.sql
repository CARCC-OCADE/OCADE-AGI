-- Objects that exist in production but whose SQL is not in supabase/migrations
-- (see supabase/migrations/MISSING_STATEMENTS.txt). They are stubbed so that the pending migrations
-- apply on a fresh local stack. The stubs carry only what those migrations touch; this file is
-- test scaffolding and is never applied to a real project.
CREATE SCHEMA IF NOT EXISTS private;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE TABLE IF NOT EXISTS public.ocade_entitlement_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
