-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260904104427
-- name: organization_ownership_before_account_deletion
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_organizations
  ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.ocade_organizations
  DROP CONSTRAINT IF EXISTS ocade_organizations_created_by_fkey;

ALTER TABLE public.ocade_organizations
  ADD CONSTRAINT ocade_organizations_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.ocade_organization_keeps_an_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  remaining integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.ocade_organizations WHERE id = OLD.organization_id
  ) THEN
    RETURN OLD;
  END IF;

  IF OLD.role <> 'owner' OR OLD.state <> 'active' THEN
    RETURN OLD;
  END IF;

  SELECT count(*) INTO remaining
    FROM public.ocade_organization_members
   WHERE organization_id = OLD.organization_id
     AND role = 'owner'
     AND state = 'active'
     AND id <> OLD.id;

  IF remaining = 0 THEN
    RAISE EXCEPTION
      'This account is the last owner of an organization. Transfer ownership or delete the organization first.'
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS ocade_organization_members_keep_an_owner
  ON public.ocade_organization_members;
CREATE TRIGGER ocade_organization_members_keep_an_owner
  BEFORE DELETE ON public.ocade_organization_members
  FOR EACH ROW EXECUTE FUNCTION public.ocade_organization_keeps_an_owner();

CREATE OR REPLACE FUNCTION public.ocade_organizations_blocking_deletion(p_user_id uuid)
RETURNS TABLE (organization_id uuid, name text, solo boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id,
         o.name,
         NOT EXISTS (
           SELECT 1
             FROM public.ocade_organization_members other
            WHERE other.organization_id = o.id
              AND other.user_id <> p_user_id
              AND other.state = 'active'
         ) AS solo
    FROM public.ocade_organizations o
    JOIN public.ocade_organization_members m
      ON m.organization_id = o.id
     AND m.user_id = p_user_id
     AND m.role = 'owner'
     AND m.state = 'active'
   WHERE (
     SELECT count(*)
       FROM public.ocade_organization_members owners
      WHERE owners.organization_id = o.id
        AND owners.role = 'owner'
        AND owners.state = 'active'
   ) = 1
   ORDER BY o.name
$$;

REVOKE ALL ON FUNCTION public.ocade_organization_keeps_an_owner()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_organizations_blocking_deletion(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_organizations_blocking_deletion(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ocade_my_organizations_blocking_deletion()
RETURNS TABLE (organization_id uuid, name text, solo boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM public.ocade_organizations_blocking_deletion(auth.uid())
$$;

REVOKE ALL ON FUNCTION public.ocade_my_organizations_blocking_deletion()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_my_organizations_blocking_deletion() TO authenticated;