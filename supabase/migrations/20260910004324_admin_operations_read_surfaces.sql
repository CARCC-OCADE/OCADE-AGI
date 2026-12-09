-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910004324
-- name: admin_operations_read_surfaces
-- ---- BEGIN STATEMENTS ----
DROP POLICY IF EXISTS "admin_usage_read" ON public.ocade_commercial_usage;
CREATE POLICY "admin_usage_read" ON public.ocade_commercial_usage FOR SELECT
  TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

DROP POLICY IF EXISTS ocade_organization_events_admin_platform_read
  ON public.ocade_organization_events;
CREATE POLICY ocade_organization_events_admin_platform_read
  ON public.ocade_organization_events FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

DROP POLICY IF EXISTS ocade_organizations_admin_platform_read ON public.ocade_organizations;
CREATE POLICY ocade_organizations_admin_platform_read
  ON public.ocade_organizations FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

CREATE OR REPLACE FUNCTION public.ocade_admin_notification_delivery(p_since timestamptz)
RETURNS TABLE (
  category text,
  channel text,
  state text,
  occurrences bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an administrator may read notification delivery.';
  END IF;

  RETURN QUERY
  SELECT n.category,
         delivery.key AS channel,
         delivery.value #>> '{}' AS state,
         count(*) AS occurrences
    FROM public.ocade_notifications n
    CROSS JOIN LATERAL jsonb_each(n.delivery) AS delivery(key, value)
   WHERE n.created_at >= p_since
   GROUP BY n.category, delivery.key, delivery.value #>> '{}'
   ORDER BY count(*) DESC, n.category, delivery.key;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_admin_notification_delivery(timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_admin_notification_delivery(timestamptz) TO authenticated;