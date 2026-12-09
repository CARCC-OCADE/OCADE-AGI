-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260902155725
-- name: mfa_recovery_credentials
-- ---- BEGIN STATEMENTS ----
-- Recovery credentials for lost second factors, as PLAN.md §B defines them.
--
-- These are NOT a parallel login factor. A code proves one thing only: that the
-- person holding an already-authenticated AAL1 session is entitled to have their
-- lost factor REMOVED. It buys a factor reset, never access to data.
--
-- ONLY KEYED HASHES ARE STORED. The plaintext is shown once and never written.
-- The hash is an HMAC under a server-held pepper rather than a bare digest, so a
-- stolen copy of this table cannot be attacked offline with a rainbow table.
--
-- THE GUESS COUNTER LIVES IN THE DATABASE, NOT IN AN ISOLATE. An in-memory
-- limiter is per-worker and resets on recycle, which multiplies every quota by
-- the number of workers. A credential that can be guessed needs a counter that
-- survives, so the attempt state is a row and the check happens inside the same
-- atomic function that consumes the code.

CREATE TABLE IF NOT EXISTS public.ocade_mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  generation integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  CONSTRAINT ocade_mfa_recovery_codes_hash_shape CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ocade_mfa_recovery_codes_user_hash_key UNIQUE (user_id, code_hash)
);

CREATE INDEX IF NOT EXISTS ocade_mfa_recovery_codes_user_unused_idx
  ON public.ocade_mfa_recovery_codes (user_id, generation)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.ocade_mfa_recovery_attempts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  failed_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  CONSTRAINT ocade_mfa_recovery_attempts_count_check CHECK (failed_count >= 0)
);

ALTER TABLE public.ocade_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_mfa_recovery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ocade_mfa_recovery_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ocade_mfa_recovery_attempts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ocade_replace_mfa_recovery_codes(
  p_user_id UUID,
  p_code_hashes text[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_generation integer;
  v_count integer;
BEGIN
  IF p_code_hashes IS NULL OR array_length(p_code_hashes, 1) IS NULL THEN
    RAISE EXCEPTION 'a recovery batch cannot be empty'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(MAX(generation), 0) + 1 INTO v_generation
    FROM public.ocade_mfa_recovery_codes WHERE user_id = p_user_id;

  DELETE FROM public.ocade_mfa_recovery_codes WHERE user_id = p_user_id;

  INSERT INTO public.ocade_mfa_recovery_codes (user_id, code_hash, generation)
    SELECT p_user_id, hash, v_generation FROM unnest(p_code_hashes) AS hash;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  DELETE FROM public.ocade_mfa_recovery_attempts WHERE user_id = p_user_id;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_consume_mfa_recovery_code(
  p_user_id UUID,
  p_code_hash text,
  p_max_failures integer DEFAULT 5,
  p_window_seconds integer DEFAULT 900,
  p_lock_seconds integer DEFAULT 900
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempts public.ocade_mfa_recovery_attempts%ROWTYPE;
  v_code_id uuid;
BEGIN
  INSERT INTO public.ocade_mfa_recovery_attempts (user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_attempts
    FROM public.ocade_mfa_recovery_attempts
    WHERE user_id = p_user_id
    FOR UPDATE;

  IF v_attempts.locked_until IS NOT NULL AND v_attempts.locked_until > now() THEN
    RETURN 'locked';
  END IF;

  IF v_attempts.window_started_at < now() - make_interval(secs => p_window_seconds) THEN
    UPDATE public.ocade_mfa_recovery_attempts
      SET failed_count = 0, window_started_at = now(), locked_until = NULL
      WHERE user_id = p_user_id;
    v_attempts.failed_count := 0;
  END IF;

  SELECT id INTO v_code_id
    FROM public.ocade_mfa_recovery_codes
    WHERE user_id = p_user_id
      AND code_hash = p_code_hash
      AND used_at IS NULL
    FOR UPDATE;

  IF v_code_id IS NULL THEN
    UPDATE public.ocade_mfa_recovery_attempts
      SET failed_count = v_attempts.failed_count + 1,
          locked_until = CASE
            WHEN v_attempts.failed_count + 1 >= p_max_failures
              THEN now() + make_interval(secs => p_lock_seconds)
            ELSE locked_until
          END
      WHERE user_id = p_user_id;

    IF v_attempts.failed_count + 1 >= p_max_failures THEN
      RETURN 'locked';
    END IF;
    RETURN 'rejected';
  END IF;

  UPDATE public.ocade_mfa_recovery_codes
    SET used_at = now()
    WHERE id = v_code_id;

  DELETE FROM public.ocade_mfa_recovery_attempts WHERE user_id = p_user_id;

  RETURN 'consumed';
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_count_mfa_recovery_codes(p_user_id UUID)
RETURNS TABLE (remaining integer, total integer, generated_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COUNT(*) FILTER (WHERE used_at IS NULL)::integer AS remaining,
    COUNT(*)::integer AS total,
    MAX(created_at) AS generated_at
  FROM public.ocade_mfa_recovery_codes
  WHERE user_id = p_user_id;
$$;

REVOKE ALL ON FUNCTION public.ocade_replace_mfa_recovery_codes(UUID, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_replace_mfa_recovery_codes(UUID, text[])
  TO service_role;

REVOKE ALL ON FUNCTION public.ocade_consume_mfa_recovery_code(UUID, text, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_consume_mfa_recovery_code(UUID, text, integer, integer, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.ocade_count_mfa_recovery_codes(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_count_mfa_recovery_codes(UUID)
  TO service_role;

COMMENT ON TABLE public.ocade_mfa_recovery_codes IS
  'Single-use factor-reset credentials. Stores only HMAC-SHA256 hashes under a server-held pepper, never plaintext. Not a login factor: a code entitles an already-authenticated AAL1 session to have a lost TOTP factor removed, and grants no access to account data.';

COMMENT ON TABLE public.ocade_mfa_recovery_attempts IS
  'Durable guess counter for recovery codes. Lives in the database rather than in an isolate because a per-worker in-memory limiter multiplies every quota by the number of workers and resets on recycle.';
