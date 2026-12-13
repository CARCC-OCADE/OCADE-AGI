-- Service-only: settles a permit once its answer is complete. It charges only a permit whose
-- transport was claimed, so a reservation that never reached the model is released, not charged.
-- Repeat calls are no-ops: the first settlement wins and is never re-charged.
-- A charge never exceeds what was reserved. Returns false when nothing was settled.
-- Idempotent: CREATE OR REPLACE with the same signature; grants reset to service_role only.
create or replace function public.ocade_finalize_generation_permit(
  p_user_id uuid, p_idempotency_key text, p_cost_hundredths bigint)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
DECLARE
  v_settled integer;
BEGIN
  IF p_cost_hundredths IS NULL OR p_cost_hundredths < 0 THEN
    RAISE EXCEPTION 'invalid commercial permit charge' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.ocade_generation_permits AS p
     SET status = 'succeeded',
         charged_hundredths = LEAST(p_cost_hundredths, p.reserved_hundredths),
         finalized_at = statement_timestamp(),
         updated_at = statement_timestamp()
   WHERE p.user_id = p_user_id
     AND p.idempotency_key = btrim(p_idempotency_key)
     AND p.status = 'reserved'
     AND p.transport_claimed_at IS NOT NULL;
  GET DIAGNOSTICS v_settled = ROW_COUNT;

  RETURN v_settled > 0;
END;
$function$;

revoke all on function public.ocade_finalize_generation_permit(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.ocade_finalize_generation_permit(uuid, text, bigint) to service_role;
