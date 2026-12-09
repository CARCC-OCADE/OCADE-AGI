-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910003714
-- name: organization_capability_and_tool_policies
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_organization_policies (
  organization_id uuid PRIMARY KEY
    REFERENCES public.ocade_organizations(id) ON DELETE CASCADE,
  withheld_capabilities text[] NOT NULL DEFAULT '{}',
  withheld_tool_domains text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT ocade_organization_policies_capabilities CHECK (
    withheld_capabilities <@ ARRAY[
      'localAI', 'privateSync', 'browser', 'computerControl', 'codeTerminal',
      'voice', 'vision', 'automationRunner', 'monitors', 'payments',
      'desktopInstaller'
    ]::text[]
  ),
  CONSTRAINT ocade_organization_policies_tool_domains CHECK (
    withheld_tool_domains <@ ARRAY[
      'os_app', 'files', 'content', 'web', 'connectors', 'cross_device'
    ]::text[]
  )
);

ALTER TABLE public.ocade_organization_policies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_organization_policies_member_read
  ON public.ocade_organization_policies;
CREATE POLICY ocade_organization_policies_member_read
  ON public.ocade_organization_policies FOR SELECT TO authenticated
  USING (public.ocade_org_role(organization_id) IS NOT NULL);

REVOKE ALL ON TABLE public.ocade_organization_policies FROM anon, authenticated;
GRANT SELECT ON TABLE public.ocade_organization_policies TO authenticated;

CREATE OR REPLACE FUNCTION public.ocade_set_organization_policy(
  p_organization_id uuid,
  p_withheld_capabilities text[],
  p_withheld_tool_domains text[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  previous public.ocade_organization_policies;
  capabilities text[] := COALESCE(p_withheld_capabilities, '{}');
  domains text[] := COALESCE(p_withheld_tool_domains, '{}');
BEGIN
  IF NOT public.ocade_org_can_administer(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may change what this organization allows.';
  END IF;

  SELECT * INTO previous
    FROM public.ocade_organization_policies
   WHERE organization_id = p_organization_id
   FOR UPDATE;

  IF previous.organization_id IS NOT NULL
     AND previous.withheld_capabilities @> capabilities
     AND previous.withheld_capabilities <@ capabilities
     AND previous.withheld_tool_domains @> domains
     AND previous.withheld_tool_domains <@ domains THEN
    RETURN 0;
  END IF;

  PERFORM public.ocade_require_recent_strong_auth('changing what this organization allows');

  INSERT INTO public.ocade_organization_policies AS existing (
    organization_id, withheld_capabilities, withheld_tool_domains, updated_at, updated_by
  )
  VALUES (p_organization_id, capabilities, domains, now(), auth.uid())
  ON CONFLICT (organization_id) DO UPDATE
    SET withheld_capabilities = EXCLUDED.withheld_capabilities,
        withheld_tool_domains = EXCLUDED.withheld_tool_domains,
        updated_at = now(),
        updated_by = auth.uid();

  PERFORM public.ocade_record_organization_event(
    p_organization_id, 'policy.changed', NULL,
    jsonb_build_object(
      'from', jsonb_build_object(
        'capabilities', to_jsonb(COALESCE(previous.withheld_capabilities, '{}'::text[])),
        'tool_domains', to_jsonb(COALESCE(previous.withheld_tool_domains, '{}'::text[]))
      ),
      'to', jsonb_build_object(
        'capabilities', to_jsonb(capabilities),
        'tool_domains', to_jsonb(domains)
      )
    )
  );
  RETURN 1;
END;
$$;

ALTER TABLE public.ocade_organization_events
  DROP CONSTRAINT IF EXISTS ocade_organization_events_event;
ALTER TABLE public.ocade_organization_events
  ADD CONSTRAINT ocade_organization_events_event CHECK (
    event IN (
      'organization.created',
      'organization.renamed',
      'organization.deleted',
      'invite.sent',
      'invite.resent',
      'invite.accepted',
      'invite.revoked',
      'member.role_changed',
      'member.deactivated',
      'member.reactivated',
      'member.removed',
      'ownership.transferred',
      'group.created',
      'group.deleted',
      'group.member_added',
      'group.member_removed',
      'policy.changed'
    )
  );

REVOKE ALL ON FUNCTION public.ocade_set_organization_policy(uuid, text[], text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_set_organization_policy(uuid, text[], text[])
  TO authenticated;