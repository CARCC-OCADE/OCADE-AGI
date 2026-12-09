-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260902120824
-- name: commercial_usage_windows
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_cloud_usage RENAME TO ocade_commercial_usage;

ALTER TABLE public.ocade_commercial_usage
  ADD COLUMN IF NOT EXISTS window_kind text NOT NULL DEFAULT 'session';
ALTER TABLE public.ocade_commercial_usage
  DROP CONSTRAINT IF EXISTS ocade_commercial_usage_window_kind_check;
ALTER TABLE public.ocade_commercial_usage
  ADD CONSTRAINT ocade_commercial_usage_window_kind_check
  CHECK (window_kind IN ('session', 'week'));

ALTER TABLE public.ocade_commercial_usage
  ADD COLUMN IF NOT EXISTS used_hundredths bigint NOT NULL DEFAULT 0;
ALTER TABLE public.ocade_commercial_usage
  DROP CONSTRAINT IF EXISTS ocade_commercial_usage_used_hundredths_check;
ALTER TABLE public.ocade_commercial_usage
  ADD CONSTRAINT ocade_commercial_usage_used_hundredths_check
  CHECK (used_hundredths >= 0);

UPDATE public.ocade_commercial_usage
  SET used_hundredths = used_count * 100
  WHERE used_hundredths = 0 AND used_count > 0;

ALTER TABLE public.ocade_commercial_usage DROP COLUMN IF EXISTS used_count;

ALTER TABLE public.ocade_commercial_usage
  DROP CONSTRAINT IF EXISTS ocade_cloud_usage_user_id_window_start_key;
ALTER TABLE public.ocade_commercial_usage
  DROP CONSTRAINT IF EXISTS ocade_commercial_usage_user_window_key;
ALTER TABLE public.ocade_commercial_usage
  ADD CONSTRAINT ocade_commercial_usage_user_window_key
  UNIQUE (user_id, window_kind, window_start);

DROP INDEX IF EXISTS public.ocade_cloud_usage_user_window_idx;
CREATE INDEX IF NOT EXISTS ocade_commercial_usage_user_window_idx
  ON public.ocade_commercial_usage (user_id, window_kind, window_start DESC);

DROP FUNCTION IF EXISTS public.ocade_consume_cloud_use(UUID, TIMESTAMPTZ, INTEGER);

CREATE OR REPLACE FUNCTION public.ocade_consume_commercial_work(
  p_user_id UUID,
  p_window_kind text,
  p_window_start TIMESTAMPTZ,
  p_cost_hundredths bigint,
  p_limit_hundredths bigint
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used bigint;
BEGIN
  IF p_cost_hundredths < 0 THEN
    RAISE EXCEPTION 'a request cannot cost less than nothing'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.ocade_commercial_usage (
    user_id, window_kind, window_start, used_hundredths
  )
  VALUES (p_user_id, p_window_kind, p_window_start, p_cost_hundredths)
  ON CONFLICT (user_id, window_kind, window_start)
  DO UPDATE SET
    used_hundredths = public.ocade_commercial_usage.used_hundredths + p_cost_hundredths
  RETURNING used_hundredths INTO v_used;

  IF p_limit_hundredths IS NOT NULL AND v_used > p_limit_hundredths THEN
    RAISE EXCEPTION 'allowance_exhausted' USING ERRCODE = 'check_violation';
  END IF;

  RETURN v_used;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_release_commercial_work(
  p_user_id UUID,
  p_window_kind text,
  p_window_start TIMESTAMPTZ,
  p_cost_hundredths bigint
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used bigint;
BEGIN
  UPDATE public.ocade_commercial_usage
    SET used_hundredths = GREATEST(0, used_hundredths - GREATEST(0, p_cost_hundredths))
    WHERE user_id = p_user_id
      AND window_kind = p_window_kind
      AND window_start = p_window_start
    RETURNING used_hundredths INTO v_used;

  RETURN COALESCE(v_used, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_consume_commercial_work(UUID, text, TIMESTAMPTZ, bigint, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_consume_commercial_work(UUID, text, TIMESTAMPTZ, bigint, bigint)
  TO service_role;

REVOKE ALL ON FUNCTION public.ocade_release_commercial_work(UUID, text, TIMESTAMPTZ, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_release_commercial_work(UUID, text, TIMESTAMPTZ, bigint)
  TO service_role;

COMMENT ON TABLE public.ocade_commercial_usage IS
  'Commercial usage ledger. One row per account, window kind and window start. Amounts are integer hundredths of a Standard Work Equivalent; Free counts whole uses, so its rows move in multiples of 100. Covers every AI surface and backend, local included.';