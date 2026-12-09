-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910013746
-- name: one_read_policy_per_role
-- ---- BEGIN STATEMENTS ----
ALTER FUNCTION public.ocade_recent_proof_window() SET search_path = '';

DROP POLICY IF EXISTS admin_usage_read ON public.ocade_commercial_usage;
DROP POLICY IF EXISTS own_usage_read ON public.ocade_commercial_usage;
CREATE POLICY ocade_commercial_usage_read
  ON public.ocade_commercial_usage FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  );

DROP POLICY IF EXISTS ocade_organization_events_admin_platform_read
  ON public.ocade_organization_events;
DROP POLICY IF EXISTS ocade_organization_events_admin_read
  ON public.ocade_organization_events;
CREATE POLICY ocade_organization_events_read
  ON public.ocade_organization_events FOR SELECT TO authenticated
  USING (
    public.ocade_org_can_administer(organization_id)
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  );

DROP POLICY IF EXISTS ocade_organizations_admin_platform_read ON public.ocade_organizations;
DROP POLICY IF EXISTS ocade_organizations_member_read ON public.ocade_organizations;
CREATE POLICY ocade_organizations_read
  ON public.ocade_organizations FOR SELECT TO authenticated
  USING (
    public.ocade_org_role(id) IS NOT NULL
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  );

DROP POLICY IF EXISTS ocade_support_articles_admin_read ON public.ocade_support_articles;
DROP POLICY IF EXISTS ocade_support_articles_public_read ON public.ocade_support_articles;
CREATE POLICY ocade_support_articles_public_read
  ON public.ocade_support_articles FOR SELECT TO anon
  USING (status = 'published');
CREATE POLICY ocade_support_articles_read
  ON public.ocade_support_articles FOR SELECT TO authenticated
  USING (
    status = 'published'
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  );