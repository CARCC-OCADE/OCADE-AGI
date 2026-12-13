-- Service-only: the edge function claims a reserved permit before it sends the request upstream.
-- One claim per permit, so a retried or duplicated transport cannot run the same generation twice.
-- A claim needs the exact user, key, generation and surface the permit was issued for, and an
-- unexpired reservation. Returns false (never NULL) when nothing was claimed.
-- Idempotent: CREATE OR REPLACE with the same signature; grants reset to service_role only.
create or replace function public.ocade_claim_generation_transport(
  p_user_id uuid, p_permit_id uuid, p_generation_id text, p_idempotency_key text, p_surface text)
returns boolean
language sql security definer set search_path = ''
as $function$
  with claimed as (
    update public.ocade_generation_permits as p
       set transport_claimed_at = statement_timestamp(),
           updated_at = statement_timestamp()
     where p.id = p_permit_id
       and p.user_id = p_user_id
       and p.idempotency_key = btrim(p_idempotency_key)
       and p.generation_id = btrim(p_generation_id)
       and p.surface = p_surface
       and p.status = 'reserved'
       and p.transport_claimed_at is null
       and p.expires_at > statement_timestamp()
     returning p.id
  )
  select exists (select 1 from claimed);
$function$;

revoke all on function public.ocade_claim_generation_transport(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.ocade_claim_generation_transport(uuid, uuid, text, text, text) to service_role;
