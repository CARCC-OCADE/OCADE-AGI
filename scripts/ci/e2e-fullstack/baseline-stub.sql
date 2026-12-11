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

-- Production-only RPC used by ocade-provider-keys to admit owner accounts. A stand-in that admits nobody,
-- so an ordinary account reaches the 403 feature_not_enabled path instead of a 503 from a missing function.
CREATE OR REPLACE FUNCTION public.ocade_account_unlimited(target_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT false $$;
REVOKE ALL ON FUNCTION public.ocade_account_unlimited(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_account_unlimited(uuid) TO service_role;
