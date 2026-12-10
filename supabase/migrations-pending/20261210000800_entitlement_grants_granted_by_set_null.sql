-- Deleting an admin account must not be blocked by the entitlements that admin granted.
-- granted_by was NOT NULL ... ON DELETE RESTRICT, which made the account-delete purge fail for any
-- user who had ever granted an entitlement. The grant stays as history; the granter link is cleared.
ALTER TABLE public.ocade_entitlement_grants ALTER COLUMN granted_by DROP NOT NULL;
ALTER TABLE public.ocade_entitlement_grants DROP CONSTRAINT IF EXISTS ocade_entitlement_grants_granted_by_fkey;
ALTER TABLE public.ocade_entitlement_grants
  ADD CONSTRAINT ocade_entitlement_grants_granted_by_fkey
  FOREIGN KEY (granted_by) REFERENCES auth.users(id) ON DELETE SET NULL;
