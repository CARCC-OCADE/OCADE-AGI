-- ocade-device-pair: one-time pairing codes, device tokens and a failure throttle.
-- Additive only. Service role only: no anon or authenticated grants and no policies.
-- Codes and tokens are stored as salted or plain SHA-256 digests, never as plaintext.

-- One row per issued code. The code itself is never stored; code_hash = sha256(code_salt || ':' || code).
CREATE TABLE IF NOT EXISTS public.ocade_device_pairings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_salt text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_device_pairings_salt_shape CHECK (code_salt ~ '^[0-9a-f]{32}$'),
  CONSTRAINT ocade_device_pairings_hash_shape CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ocade_device_pairings_lifetime CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS ocade_device_pairings_live_idx
  ON public.ocade_device_pairings (expires_at) WHERE consumed_at IS NULL;

ALTER TABLE public.ocade_device_pairings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ocade_device_pairings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ocade_device_pairings TO service_role;

-- One row per issued device token. Only sha256(token) is stored. revoked_at ends access.
CREATE TABLE IF NOT EXISTS public.ocade_device_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL REFERENCES public.jarvis_devices(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT ocade_device_tokens_hash_shape CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX IF NOT EXISTS ocade_device_tokens_device_idx ON public.ocade_device_tokens (device_id);
CREATE INDEX IF NOT EXISTS ocade_device_tokens_user_idx ON public.ocade_device_tokens (user_id);

ALTER TABLE public.ocade_device_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ocade_device_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ocade_device_tokens TO service_role;

-- Failed completions per client address hash. A code cannot be attributed to a pairing on a
-- wrong guess, so the limit is per client. window_started_at resets after the window.
CREATE TABLE IF NOT EXISTS public.ocade_device_pair_throttle (
  client_hash text PRIMARY KEY,
  failures integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_device_pair_throttle_hash_shape CHECK (client_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ocade_device_pair_throttle_failures_check CHECK (failures >= 0)
);

ALTER TABLE public.ocade_device_pair_throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ocade_device_pair_throttle FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ocade_device_pair_throttle TO service_role;

-- Atomic increment. Starts a new window when the old one has expired.
CREATE OR REPLACE FUNCTION public.ocade_device_pair_record_failure(p_client_hash text, p_window_seconds integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_failures integer;
BEGIN
  INSERT INTO public.ocade_device_pair_throttle AS t (client_hash, failures, window_started_at)
  VALUES (p_client_hash, 1, now())
  ON CONFLICT (client_hash) DO UPDATE SET
    failures = CASE WHEN t.window_started_at < now() - make_interval(secs => p_window_seconds)
      THEN 1 ELSE t.failures + 1 END,
    window_started_at = CASE WHEN t.window_started_at < now() - make_interval(secs => p_window_seconds)
      THEN now() ELSE t.window_started_at END
  RETURNING t.failures INTO v_failures;

  RETURN v_failures;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_device_pair_record_failure(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_device_pair_record_failure(text, integer) TO service_role;
