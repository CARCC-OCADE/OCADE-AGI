-- Reverses 20261210000800. Fails, on purpose, when a grant already lost its granter (granted_by is
-- NULL): restoring NOT NULL would need invented data. Fix those rows by hand first.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.ocade_entitlement_grants WHERE granted_by IS NULL) THEN
    RAISE EXCEPTION 'ocade_entitlement_grants has rows with granted_by NULL; reassign them before the down migration';
  END IF;
END $$;
ALTER TABLE public.ocade_entitlement_grants DROP CONSTRAINT IF EXISTS ocade_entitlement_grants_granted_by_fkey;
ALTER TABLE public.ocade_entitlement_grants
  ADD CONSTRAINT ocade_entitlement_grants_granted_by_fkey
  FOREIGN KEY (granted_by) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public.ocade_entitlement_grants ALTER COLUMN granted_by SET NOT NULL;
