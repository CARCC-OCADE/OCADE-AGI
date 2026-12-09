-- Device pairing: one-time website codes, a browser-side bind, and hashed device tokens.
--
-- Pending draft. Not applied to any Supabase project. Contract: supabase/contracts/ocade-device-pair.md
--
-- A paired companion is a public.jarvis_devices row with user_id set (the account that issued the
-- code), kind 'agent', and no enrollment_expires_at. The public_key identity columns from
-- 20260926111541_jarvis_device_identity are left alone. The device's bearer token is stored only as
-- its SHA-256 hash, in public.jarvis_device_tokens, and is returned only to the companion.
--
-- Access: RLS is enabled with no policies, and anon / authenticated / public are revoked. Only the
-- service role (edge function) reads or writes these tables. The issue function runs as its owner
-- and checks auth.uid() itself.

-- 1. One live code per account -----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.jarvis_pairing_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  -- The device row the browser bind created for this code, if the bind has run.
  device_id uuid REFERENCES public.jarvis_devices(id) ON DELETE SET NULL,
  -- Set when the code is redeemed by the companion, or when the account issues a newer code.
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jarvis_pairing_codes_hash_shape CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT jarvis_pairing_codes_window CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS jarvis_pairing_codes_live_hash
  ON public.jarvis_pairing_codes (code_hash) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS jarvis_pairing_codes_user_idx ON public.jarvis_pairing_codes (user_id);
CREATE INDEX IF NOT EXISTS jarvis_pairing_codes_device_idx ON public.jarvis_pairing_codes (device_id);
-- Issue and cleanup scan for expired codes; without this every issue reads the whole table.
CREATE INDEX IF NOT EXISTS jarvis_pairing_codes_expires_idx ON public.jarvis_pairing_codes (expires_at);

-- 2. Hashed device tokens ----------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.jarvis_device_tokens (
  device_id uuid PRIMARY KEY REFERENCES public.jarvis_devices(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jarvis_device_tokens_hash_shape CHECK (token_hash ~ '^[0-9a-f]{64}$')
);

-- 3. Per-source failure counter (a wrong code does not identify which code it aimed at) ---------

CREATE TABLE IF NOT EXISTS public.jarvis_pairing_attempts (
  source_hash text PRIMARY KEY,
  failed integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jarvis_pairing_attempts_source_shape CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT jarvis_pairing_attempts_failed_range CHECK (failed >= 0)
);
-- Every check prunes rows by window_started_at. Without this index each call scans the table.
CREATE INDEX IF NOT EXISTS jarvis_pairing_attempts_window_idx ON public.jarvis_pairing_attempts (window_started_at);

-- 4. Row security and grants --------------------------------------------------------------------

ALTER TABLE public.jarvis_pairing_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jarvis_device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jarvis_pairing_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.jarvis_pairing_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.jarvis_device_tokens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.jarvis_pairing_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.jarvis_pairing_codes TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.jarvis_device_tokens TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.jarvis_pairing_attempts TO service_role;

-- 5. Issue a code for the signed-in account (website) -------------------------------------------

CREATE OR REPLACE FUNCTION public.ocade_issue_device_pairing_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  u uuid := auth.uid();
  v_bits bigint;
  v_code text;
  v_hash text;
  v_attempt integer := 0;
BEGIN
  IF u IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Issues for one account run one at a time, so the count below cannot be raced past.
  PERFORM pg_advisory_xact_lock(hashtextextended('ocade-pair-issue:' || u::text, 0));
  -- At most 5 codes per account in any 10 minutes. Other accounts are not affected.
  IF (SELECT count(*) FROM public.jarvis_pairing_codes AS c
       WHERE c.user_id = u AND c.created_at > now() - INTERVAL '10 minutes') >= 5 THEN
    RAISE EXCEPTION 'Too many pairing codes issued; wait before issuing another'
      USING ERRCODE = 'configuration_limit_exceeded';
  END IF;

  -- A browser bind that the companion never completed leaves a device row with no token. Its code
  -- is now closed or expired, so the row is removed. Only this account's rows are touched, and
  -- devices with a token are never touched.
  DELETE FROM public.jarvis_devices AS d
   WHERE d.user_id = u
     AND d.id IN (
           SELECT c.device_id FROM public.jarvis_pairing_codes AS c
            WHERE c.user_id = u AND (c.closed_at IS NOT NULL OR c.expires_at < now())
              AND c.device_id IS NOT NULL
         )
     AND NOT EXISTS (SELECT 1 FROM public.jarvis_device_tokens AS t WHERE t.device_id = d.id);
  DELETE FROM public.jarvis_pairing_codes WHERE user_id = u AND expires_at < now() - INTERVAL '1 day';
  UPDATE public.jarvis_pairing_codes SET closed_at = now() WHERE user_id = u AND closed_at IS NULL;

  LOOP
    v_attempt := v_attempt + 1;
    IF v_attempt > 20 THEN
      RAISE EXCEPTION 'Could not issue a pairing code' USING ERRCODE = 'check_violation';
    END IF;
    -- 32 random bits from a version 4 UUID. Values at or above 4294000000 are rejected so that
    -- every six-digit code is equally likely.
    v_bits := ('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint;
    CONTINUE WHEN v_bits >= 4294000000;
    v_code := lpad((v_bits % 1000000)::text, 6, '0');
    v_hash := encode(sha256(convert_to(v_code, 'UTF8')), 'hex');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.jarvis_pairing_codes AS c WHERE c.code_hash = v_hash AND c.closed_at IS NULL
    );
  END LOOP;

  INSERT INTO public.jarvis_pairing_codes (user_id, code_hash, expires_at)
  VALUES (u, v_hash, now() + INTERVAL '10 minutes');

  RETURN v_code;
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_issue_device_pairing_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_issue_device_pairing_code() TO authenticated;

-- 6. Per-source limit helpers (service role only) -----------------------------------------------

-- Two counters per 10-minute window: each source may fail 10 times, and all sources together may
-- fail 50 times. The global counter is one row keyed by sha256('pair-global'). A source key is
-- sha256('pair-source:' || address), so the two keys cannot collide. The global cap stops a client
-- from rotating addresses to get fresh per-source counters.
--
-- True while either counter is at its limit. Both counter rows are inserted, then locked, before the
-- decision is read. A key seen for the first time has no row to lock yet, so the insert is what
-- makes concurrent callers queue behind one another: a second insert of the same key waits for the
-- first transaction. Locks are taken in a fixed order (source, then global), so callers cannot deadlock.
CREATE OR REPLACE FUNCTION public.ocade_pairing_source_blocked(p_source_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_global text := encode(sha256(convert_to('pair-global', 'UTF8')), 'hex');
  v_source public.jarvis_pairing_attempts%ROWTYPE;
  v_all public.jarvis_pairing_attempts%ROWTYPE;
BEGIN
  -- Counter rows whose window has ended are no longer counted, so they are removed.
  DELETE FROM public.jarvis_pairing_attempts WHERE window_started_at < now() - INTERVAL '10 minutes';

  INSERT INTO public.jarvis_pairing_attempts (source_hash) VALUES (p_source_hash) ON CONFLICT (source_hash) DO NOTHING;
  INSERT INTO public.jarvis_pairing_attempts (source_hash) VALUES (v_global) ON CONFLICT (source_hash) DO NOTHING;

  SELECT * INTO v_source FROM public.jarvis_pairing_attempts WHERE source_hash = p_source_hash FOR UPDATE;
  SELECT * INTO v_all FROM public.jarvis_pairing_attempts WHERE source_hash = v_global FOR UPDATE;

  RETURN v_source.failed >= 10 OR v_all.failed >= 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_pairing_record_failure(p_source_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_key text;
BEGIN
  FOREACH v_key IN ARRAY ARRAY[p_source_hash, encode(sha256(convert_to('pair-global', 'UTF8')), 'hex')] LOOP
    INSERT INTO public.jarvis_pairing_attempts AS a (source_hash, failed, window_started_at)
    VALUES (v_key, 1, now())
    ON CONFLICT (source_hash) DO UPDATE SET
      failed = CASE WHEN a.window_started_at > now() - INTERVAL '10 minutes' THEN a.failed + 1 ELSE 1 END,
      window_started_at = CASE WHEN a.window_started_at > now() - INTERVAL '10 minutes'
        THEN a.window_started_at ELSE now() END;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_pairing_source_blocked(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_pairing_record_failure(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_pairing_source_blocked(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ocade_pairing_record_failure(text) TO service_role;

-- 7. Browser bind: {code} only. Creates the device row and returns it. Issues no token. ----------
-- Returns jsonb: {status: bound, device: {id, name}} | {status: invalid_code} | {status: too_many_attempts}.

CREATE OR REPLACE FUNCTION public.ocade_bind_device_pairing(p_code_hash text, p_source_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_code public.jarvis_pairing_codes%ROWTYPE;
  v_device public.jarvis_devices%ROWTYPE;
BEGIN
  IF public.ocade_pairing_source_blocked(p_source_hash) THEN
    RETURN jsonb_build_object('status', 'too_many_attempts');
  END IF;

  SELECT * INTO v_code FROM public.jarvis_pairing_codes AS c
   WHERE c.code_hash = p_code_hash AND c.closed_at IS NULL AND c.expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.ocade_pairing_record_failure(p_source_hash);
    RETURN jsonb_build_object('status', 'invalid_code');
  END IF;

  IF v_code.device_id IS NULL THEN
    INSERT INTO public.jarvis_devices (user_id, kind) VALUES (v_code.user_id, 'agent')
    RETURNING * INTO v_device;
    UPDATE public.jarvis_pairing_codes SET device_id = v_device.id WHERE id = v_code.id;
  ELSE
    SELECT * INTO v_device FROM public.jarvis_devices WHERE id = v_code.device_id;
  END IF;

  RETURN jsonb_build_object('status', 'bound', 'device', jsonb_build_object('id', v_device.id, 'name', v_device.name));
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_bind_device_pairing(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_bind_device_pairing(text, text) TO service_role;

-- 8. Companion redeem: {code, device_name, platform}. Issues the token, once. -------------------
-- Returns jsonb: {status: paired, device_id} | {status: invalid_code} | {status: too_many_attempts}.
-- The code is closed, the device row is written or completed, and the token hash is stored in one
-- transaction, so a reused or raced code is redeemed at most once.

CREATE OR REPLACE FUNCTION public.ocade_redeem_device_pairing(
  p_code_hash text,
  p_source_hash text,
  p_device_name text,
  p_platform text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_code public.jarvis_pairing_codes%ROWTYPE;
  v_device uuid;
BEGIN
  IF public.ocade_pairing_source_blocked(p_source_hash) THEN
    RETURN jsonb_build_object('status', 'too_many_attempts');
  END IF;

  -- The locked select is the single-use check: a second redemption waits on the row lock, then
  -- finds closed_at set and matches nothing.
  SELECT * INTO v_code FROM public.jarvis_pairing_codes AS c
   WHERE c.code_hash = p_code_hash AND c.closed_at IS NULL AND c.expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.ocade_pairing_record_failure(p_source_hash);
    RETURN jsonb_build_object('status', 'invalid_code');
  END IF;

  UPDATE public.jarvis_pairing_codes SET closed_at = now() WHERE id = v_code.id;

  IF v_code.device_id IS NULL THEN
    INSERT INTO public.jarvis_devices (user_id, name, platform, kind, last_seen_at)
    VALUES (v_code.user_id, p_device_name, p_platform, 'agent', now())
    RETURNING id INTO v_device;
  ELSE
    UPDATE public.jarvis_devices
       SET name = p_device_name, platform = p_platform, last_seen_at = now()
     WHERE id = v_code.device_id AND user_id = v_code.user_id AND revoked_at IS NULL
    RETURNING id INTO v_device;
    IF v_device IS NULL THEN
      RAISE EXCEPTION 'bound device is no longer available';
    END IF;
  END IF;

  INSERT INTO public.jarvis_device_tokens (device_id, token_hash) VALUES (v_device, p_token_hash);

  RETURN jsonb_build_object('status', 'paired', 'device_id', v_device);
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_redeem_device_pairing(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_redeem_device_pairing(text, text, text, text, text) TO service_role;
