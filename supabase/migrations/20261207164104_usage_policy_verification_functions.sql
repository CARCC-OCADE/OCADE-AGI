-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207164104
-- name: usage_policy_verification_functions
-- ---- BEGIN STATEMENTS ----
CREATE OR REPLACE FUNCTION private.ocade_acquire_generation_permit_verification(p_user_id uuid, p_idempotency_key text, p_generation_id text, p_surface text, p_tier text, p_session_limit_hundredths bigint, p_week_limit_hundredths bigint, p_reserved_hundredths bigint)
 RETURNS TABLE(permit_id uuid, outcome text, reserved_hundredths bigint, session_reset_at timestamp with time zone, week_reset_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_now timestamptz := statement_timestamp();
  v_anchor timestamptz;
  v_elapsed_seconds numeric;
  v_session_start timestamptz;
  v_session_reset timestamptz;
  v_week_start timestamptz;
  v_week_reset timestamptz;
  v_existing record;
  v_permit_id uuid;
  v_policy record;
  v_outcome text;
BEGIN
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) NOT BETWEEN 1 AND 200
     OR p_generation_id IS NULL OR length(btrim(p_generation_id)) NOT BETWEEN 1 AND 200
     OR p_surface IS NULL OR p_surface NOT IN ('chat', 'jarvis')
     OR p_tier NOT IN ('free', 'pro', 'max')
     OR p_session_limit_hundredths <= 0
     OR p_reserved_hundredths <= 0
     OR (p_week_limit_hundredths IS NOT NULL AND p_week_limit_hundredths <= 0)
  THEN
    RAISE EXCEPTION 'invalid commercial permit request' USING ERRCODE = 'check_violation';
  END IF;

  SELECT u.created_at INTO v_anchor
    FROM public.profiles AS u
   WHERE u.id = p_user_id
   FOR UPDATE;
  IF v_anchor IS NULL THEN
    RAISE EXCEPTION 'unknown commercial usage account' USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT * INTO v_policy FROM private.ocade_policy_for_user(p_user_id);
  p_tier := v_policy.tier;
  p_reserved_hundredths := 100;
  p_session_limit_hundredths := (CASE WHEN p_surface='jarvis' THEN v_policy.work_limit ELSE v_policy.chat_limit END)*100;
  p_week_limit_hundredths := v_policy.week_limit*100;
  PERFORM public.ocade_expire_commercial_permits(p_user_id, v_now);

  SELECT p.* INTO v_existing
    FROM public.ocade_generation_permits AS p
   WHERE p.user_id = p_user_id AND p.idempotency_key = btrim(p_idempotency_key)
   FOR UPDATE;

  IF FOUND AND v_existing.status = 'succeeded' THEN
    RETURN QUERY SELECT v_existing.id, 'duplicate_completed'::text,
      v_existing.reserved_hundredths, v_existing.session_reset_at,
      v_existing.week_reset_at;
    RETURN;
  END IF;
  IF FOUND AND v_existing.status = 'reserved' THEN
    IF v_existing.generation_id <> btrim(p_generation_id)
       OR v_existing.surface <> p_surface THEN
      RETURN QUERY SELECT v_existing.id, 'idempotency_conflict'::text,
        v_existing.reserved_hundredths, v_existing.session_reset_at,
        v_existing.week_reset_at;
      RETURN;
    END IF;
    RETURN QUERY SELECT v_existing.id, 'granted'::text,
      v_existing.reserved_hundredths, v_existing.session_reset_at,
      v_existing.week_reset_at;
    RETURN;
  END IF;
  -- A settled permit is never re-armed under another surface's allowance.
  IF FOUND AND v_existing.surface <> p_surface THEN
    RETURN QUERY SELECT v_existing.id, 'idempotency_conflict'::text,
      v_existing.reserved_hundredths, v_existing.session_reset_at,
      v_existing.week_reset_at;
    RETURN;
  END IF;

  v_elapsed_seconds := GREATEST(0, EXTRACT(epoch FROM (v_now - v_anchor)));
  v_session_start := v_anchor
    + FLOOR(v_elapsed_seconds / 23280) * INTERVAL '23280 seconds';
  v_session_reset := v_session_start + INTERVAL '388 minutes';
  v_week_start := v_anchor
    + FLOOR(v_elapsed_seconds / 604800) * INTERVAL '604800 seconds';
  v_week_reset := v_week_start + INTERVAL '7 days';

  v_outcome := private.ocade_check_online_quota(p_user_id,p_surface,v_session_start,v_week_start,p_reserved_hundredths);
  IF v_outcome IS NOT NULL THEN
    RETURN QUERY SELECT NULL::uuid,v_outcome,0::bigint,v_session_reset,v_week_reset;
    RETURN;
  END IF;
  BEGIN
    PERFORM public.ocade_consume_commercial_work(
      p_user_id, public.ocade_usage_window_kind(p_surface, 'session'), v_session_start,
      p_reserved_hundredths, NULL::bigint
    );
  EXCEPTION WHEN check_violation THEN
    RETURN QUERY SELECT NULL::uuid, 'session_exhausted'::text,
      0::bigint, v_session_reset, v_week_reset;
    RETURN;
  END;

  IF p_week_limit_hundredths IS NOT NULL THEN
    BEGIN
      PERFORM public.ocade_consume_commercial_work(
        p_user_id, public.ocade_usage_window_kind(p_surface, 'week'), v_week_start,
        p_reserved_hundredths, NULL::bigint
      );
    EXCEPTION WHEN check_violation THEN
      PERFORM public.ocade_release_commercial_work(
        p_user_id, public.ocade_usage_window_kind(p_surface, 'session'), v_session_start,
        p_reserved_hundredths
      );
      RETURN QUERY SELECT NULL::uuid, 'week_exhausted'::text,
        0::bigint, v_session_reset, v_week_reset;
      RETURN;
    END;
  END IF;

  IF v_existing.id IS NULL THEN
    INSERT INTO public.ocade_generation_permits (
      user_id, idempotency_key, generation_id, surface, tier, status,
      reserved_hundredths, charged_hundredths,
      session_limit_hundredths, week_limit_hundredths,
      session_window_start, session_reset_at, week_window_start, week_reset_at,
      issued_at, expires_at, finalized_at, release_reason, updated_at
    ) VALUES (
      p_user_id, btrim(p_idempotency_key), btrim(p_generation_id), p_surface,
      p_tier, 'reserved', p_reserved_hundredths, NULL,
      p_session_limit_hundredths, p_week_limit_hundredths,
      v_session_start, v_session_reset, v_week_start, v_week_reset,
      v_now, LEAST(v_session_reset, v_now + INTERVAL '30 minutes'),
      NULL, NULL, v_now
    ) RETURNING id INTO v_permit_id;
  ELSE
    v_permit_id := v_existing.id;
    UPDATE public.ocade_generation_permits AS p
       SET generation_id = btrim(p_generation_id), surface = p_surface,
           tier = p_tier, status = 'reserved',
           reserved_hundredths = p_reserved_hundredths,
           charged_hundredths = NULL,
           session_limit_hundredths = p_session_limit_hundredths,
           week_limit_hundredths = p_week_limit_hundredths,
           session_window_start = v_session_start,
           session_reset_at = v_session_reset,
           week_window_start = v_week_start,
           week_reset_at = v_week_reset,
           issued_at = v_now,
           expires_at = LEAST(v_session_reset, v_now + INTERVAL '30 minutes'),
           finalized_at = NULL, release_reason = NULL, updated_at = v_now
     WHERE p.id = v_permit_id;
  END IF;

  RETURN QUERY SELECT v_permit_id, 'granted'::text,
    p_reserved_hundredths, v_session_reset, v_week_reset;
END;
$function$;

CREATE OR REPLACE FUNCTION private.ocade_allocate_offline_usage_verification(p_user_id uuid, p_device_id uuid, p_browser_install_id text, p_device_public_key text, p_request_key text, p_tier text, p_session_limit_hundredths bigint, p_week_limit_hundredths bigint, p_amount_hundredths bigint, p_preissue boolean DEFAULT false)
 RETURNS TABLE(lease_id uuid, outcome text, tier text, allocated_hundredths bigint, consumed_hundredths bigint, sequence_start bigint, sequence_end bigint, session_window_start timestamp with time zone, session_reset_at timestamp with time zone, week_window_start timestamp with time zone, week_reset_at timestamp with time zone, issued_at timestamp with time zone, not_before timestamp with time zone, expires_at timestamp with time zone, preissued boolean)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_now timestamptz := statement_timestamp();
  v_anchor timestamptz;
  v_target timestamptz;
  v_elapsed numeric;
  v_session_start timestamptz;
  v_session_reset timestamptz;
  v_week_start timestamptz;
  v_week_reset timestamptz;
  v_policy record;
  v_lease public.ocade_device_usage_leases%ROWTYPE;
  v_allocation public.ocade_offline_usage_allocations%ROWTYPE;
BEGIN
  IF p_tier NOT IN ('free', 'pro', 'max')
     OR p_session_limit_hundredths <= 0
     OR (p_week_limit_hundredths IS NOT NULL AND p_week_limit_hundredths <= 0)
     OR p_amount_hundredths <= 0
     OR length(btrim(p_request_key)) NOT BETWEEN 1 AND 200
     OR length(btrim(p_browser_install_id)) NOT BETWEEN 1 AND 200
     OR length(btrim(p_device_public_key)) NOT BETWEEN 40 AND 60
  THEN
    RAISE EXCEPTION 'invalid offline allocation request' USING ERRCODE = 'check_violation';
  END IF;

  SELECT u.created_at INTO v_anchor
    FROM public.profiles AS u WHERE u.id = p_user_id FOR UPDATE;
  IF v_anchor IS NULL THEN
    RAISE EXCEPTION 'unknown offline usage account' USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT * INTO v_policy FROM private.ocade_policy_for_user(p_user_id);
  p_tier := v_policy.tier;
  p_session_limit_hundredths := coalesce(v_policy.offline_limit*100,9223372036854775807);
  p_week_limit_hundredths := NULL;
  PERFORM 1
    FROM public.devices AS d
    JOIN public.browser_grants AS b
      ON b.device_id = d.id AND b.user_id = d.user_id
   WHERE d.id = p_device_id AND d.user_id = p_user_id
     AND d.revoked_at IS NULL AND b.revoked_at IS NULL
     AND b.browser_install_id = btrim(p_browser_install_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'device or browser grant is not active for this account'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.ocade_device_usage_keys (
    device_id, user_id, algorithm, public_key_base64
  ) VALUES (
    p_device_id, p_user_id, 'Ed25519', btrim(p_device_public_key)
  )
  ON CONFLICT (device_id) DO NOTHING;
  PERFORM 1 FROM public.ocade_device_usage_keys AS k
   WHERE k.device_id = p_device_id AND k.user_id = p_user_id
     AND k.revoked_at IS NULL AND k.public_key_base64 = btrim(p_device_public_key);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'device offline-usage key does not match its registered key'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM public.ocade_expire_commercial_permits(p_user_id, v_now);
  PERFORM public.ocade_expire_offline_usage_leases(p_user_id, v_now);
  SELECT a.* INTO v_allocation
    FROM public.ocade_offline_usage_allocations AS a
   WHERE a.user_id = p_user_id AND a.request_key = btrim(p_request_key);
  IF FOUND THEN
    SELECT l.* INTO v_lease FROM public.ocade_device_usage_leases AS l
     WHERE l.id = v_allocation.lease_id;
    RETURN QUERY SELECT v_lease.id, 'duplicate'::text, v_lease.tier,
      v_lease.allocated_hundredths, v_lease.consumed_hundredths,
      v_lease.sequence_start, v_lease.sequence_end,
      v_lease.session_window_start, v_lease.session_reset_at,
      v_lease.week_window_start, v_lease.week_reset_at,
      v_lease.issued_at, v_lease.not_before, v_lease.expires_at,
      (v_lease.not_before > v_now);
    RETURN;
  END IF;

  v_elapsed := GREATEST(0, EXTRACT(epoch FROM (v_now - v_anchor)));
  v_session_start := v_anchor + FLOOR(v_elapsed / 23280) * INTERVAL '23280 seconds';
  IF p_preissue THEN v_session_start := v_session_start + INTERVAL '388 minutes'; END IF;
  v_session_reset := v_session_start + INTERVAL '388 minutes';
  v_target := v_session_start + INTERVAL '1 second';
  v_elapsed := GREATEST(0, EXTRACT(epoch FROM (v_target - v_anchor)));
  v_week_start := v_anchor + FLOOR(v_elapsed / 604800) * INTERVAL '604800 seconds';
  v_week_reset := v_week_start + INTERVAL '7 days';

  IF p_preissue THEN
    SELECT l.* INTO v_lease
      FROM public.ocade_device_usage_leases AS l
     WHERE l.user_id = p_user_id AND l.device_id = p_device_id
       AND l.session_window_start = v_session_start AND l.preissued
       AND l.status IN ('pending_signature', 'preissued')
     FOR UPDATE;
    IF FOUND THEN
      RETURN QUERY SELECT v_lease.id, 'duplicate'::text, v_lease.tier,
        v_lease.allocated_hundredths, v_lease.consumed_hundredths,
        v_lease.sequence_start, v_lease.sequence_end,
        v_lease.session_window_start, v_lease.session_reset_at,
        v_lease.week_window_start, v_lease.week_reset_at,
        v_lease.issued_at, v_lease.not_before, v_lease.expires_at, true;
      RETURN;
    END IF;
  END IF;

  IF NOT private.ocade_check_offline_quota(p_user_id,v_session_start,p_amount_hundredths) THEN
    RETURN QUERY SELECT NULL::uuid,'session_exhausted'::text,p_tier,
      0::bigint,0::bigint,1::bigint,1000000::bigint,
      v_session_start,v_session_reset,v_week_start,v_week_reset,
      v_now,v_session_start,v_session_reset,p_preissue;
    RETURN;
  END IF;
  BEGIN
    PERFORM public.ocade_consume_commercial_work(
      p_user_id, 'session', v_session_start, p_amount_hundredths,
      NULL::bigint
    );
  EXCEPTION WHEN check_violation THEN
    RETURN QUERY SELECT NULL::uuid, 'session_exhausted'::text, p_tier,
      0::bigint, 0::bigint, 1::bigint, 1000000::bigint,
      v_session_start, v_session_reset, v_week_start, v_week_reset,
      v_now, v_session_start, v_session_reset, p_preissue;
    RETURN;
  END;
  IF p_week_limit_hundredths IS NOT NULL THEN
    BEGIN
      PERFORM public.ocade_consume_commercial_work(
        p_user_id, 'week', v_week_start, p_amount_hundredths,
        p_week_limit_hundredths
      );
    EXCEPTION WHEN check_violation THEN
      PERFORM public.ocade_release_commercial_work(
        p_user_id, 'session', v_session_start, p_amount_hundredths
      );
      RETURN QUERY SELECT NULL::uuid, 'week_exhausted'::text, p_tier,
        0::bigint, 0::bigint, 1::bigint, 1000000::bigint,
        v_session_start, v_session_reset, v_week_start, v_week_reset,
        v_now, v_session_start, v_session_reset, p_preissue;
      RETURN;
    END;
  END IF;

  -- Every allocation is an independently signed block. A refill never mutates
  -- an already usable lease, so a signing outage cannot invalidate or release
  -- capacity the device already owns.
  INSERT INTO public.ocade_device_usage_leases (
    user_id, device_id, tier, status, allocated_hundredths,
    session_window_start, session_reset_at, week_window_start, week_reset_at,
    issued_at, not_before, expires_at, preissued
  ) VALUES (
    p_user_id, p_device_id, p_tier, 'pending_signature', p_amount_hundredths,
    v_session_start, v_session_reset, v_week_start, v_week_reset,
    v_now, v_session_start, v_session_reset, p_preissue
  ) RETURNING * INTO v_lease;

  INSERT INTO public.ocade_offline_usage_allocations (
    user_id, device_id, lease_id, request_key, amount_hundredths
  ) VALUES (
    p_user_id, p_device_id, v_lease.id, btrim(p_request_key), p_amount_hundredths
  );

  RETURN QUERY SELECT v_lease.id, 'allocated'::text, v_lease.tier,
    v_lease.allocated_hundredths, v_lease.consumed_hundredths,
    v_lease.sequence_start, v_lease.sequence_end,
    v_lease.session_window_start, v_lease.session_reset_at,
    v_lease.week_window_start, v_lease.week_reset_at,
    v_lease.issued_at, v_lease.not_before, v_lease.expires_at, v_lease.preissued;
END;
$function$;
