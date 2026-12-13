-- Service-only owner lookup used by the ocade-provider-keys edge function.
-- A thin wrapper over private.ocade_usage_unlimited, the same rule the usage policy applies,
-- so the edge function and the quota code cannot disagree about who is unlimited.
-- Idempotent: CREATE OR REPLACE keeps the signature and return shape; the grants are reset
-- so that only service_role can call it. Reading another account's grants is not for clients.
create or replace function public.ocade_account_unlimited(target_user uuid)
returns table(why text, ends_at timestamp with time zone)
language sql stable security definer set search_path = ''
as $function$
  select u.why, u.ends_at from private.ocade_usage_unlimited(target_user) as u;
$function$;

revoke all on function public.ocade_account_unlimited(uuid) from public, anon, authenticated;
grant execute on function public.ocade_account_unlimited(uuid) to service_role;
