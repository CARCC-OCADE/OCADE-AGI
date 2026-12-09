-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260904061307
-- name: ocade_organizations_and_membership
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_organizations_name CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  CONSTRAINT ocade_organizations_slug CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  CONSTRAINT ocade_organizations_slug_key UNIQUE (slug)
);

CREATE TABLE IF NOT EXISTS public.ocade_organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.ocade_organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  state text NOT NULL DEFAULT 'active',
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_organization_members_role CHECK (role IN ('owner', 'admin', 'member')),
  CONSTRAINT ocade_organization_members_state CHECK (state IN ('active', 'deactivated')),
  CONSTRAINT ocade_organization_members_unique UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS ocade_organization_members_user_idx
  ON public.ocade_organization_members (user_id);

CREATE INDEX IF NOT EXISTS ocade_organization_members_owners_idx
  ON public.ocade_organization_members (organization_id)
  WHERE role = 'owner' AND state = 'active';

CREATE TABLE IF NOT EXISTS public.ocade_organization_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.ocade_organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'member',
  token_hash text NOT NULL,
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT ocade_organization_invites_role CHECK (role IN ('owner', 'admin', 'member')),
  CONSTRAINT ocade_organization_invites_email CHECK (email = lower(email) AND email LIKE '%_@_%'),
  CONSTRAINT ocade_organization_invites_token CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ocade_organization_invites_token_key UNIQUE (token_hash),
  CONSTRAINT ocade_organization_invites_settled CHECK (
    accepted_at IS NULL OR revoked_at IS NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS ocade_organization_invites_open_idx
  ON public.ocade_organization_invites (organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.ocade_organization_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.ocade_organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_organization_groups_name CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  CONSTRAINT ocade_organization_groups_unique UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS public.ocade_organization_group_members (
  group_id uuid NOT NULL REFERENCES public.ocade_organization_groups(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.ocade_organization_members(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, member_id)
);

CREATE TABLE IF NOT EXISTS public.ocade_organization_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.ocade_organizations(id) ON DELETE CASCADE,
  event text NOT NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subject_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_organization_events_event CHECK (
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
      'group.member_removed'
    )
  )
);

CREATE INDEX IF NOT EXISTS ocade_organization_events_org_time_idx
  ON public.ocade_organization_events (organization_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.ocade_record_organization_event(
  p_organization_id uuid,
  p_event text,
  p_subject_id uuid DEFAULT NULL,
  p_detail jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.ocade_organization_events
    (organization_id, event, actor_id, subject_id, detail)
  VALUES (p_organization_id, p_event, auth.uid(), p_subject_id, p_detail)
$$;

CREATE OR REPLACE FUNCTION public.ocade_org_role(p_organization_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
    FROM public.ocade_organization_members
   WHERE auth.uid() IS NOT NULL
     AND organization_id = p_organization_id
     AND user_id = auth.uid()
     AND state = 'active'
$$;

CREATE OR REPLACE FUNCTION public.ocade_org_can_administer(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND COALESCE(public.ocade_org_role(p_organization_id) IN ('owner', 'admin'), false)
$$;

CREATE OR REPLACE FUNCTION public.ocade_org_is_owner(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND COALESCE(public.ocade_org_role(p_organization_id) = 'owner', false)
$$;

ALTER TABLE public.ocade_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_organization_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_organization_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_organization_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_organization_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_organizations_member_read ON public.ocade_organizations;
CREATE POLICY ocade_organizations_member_read
  ON public.ocade_organizations FOR SELECT TO authenticated
  USING (public.ocade_org_role(id) IS NOT NULL);

DROP POLICY IF EXISTS ocade_organization_members_read ON public.ocade_organization_members;
CREATE POLICY ocade_organization_members_read
  ON public.ocade_organization_members FOR SELECT TO authenticated
  USING (public.ocade_org_role(organization_id) IS NOT NULL);

DROP POLICY IF EXISTS ocade_organization_invites_admin_read ON public.ocade_organization_invites;
CREATE POLICY ocade_organization_invites_admin_read
  ON public.ocade_organization_invites FOR SELECT TO authenticated
  USING (public.ocade_org_can_administer(organization_id));

DROP POLICY IF EXISTS ocade_organization_groups_read ON public.ocade_organization_groups;
CREATE POLICY ocade_organization_groups_read
  ON public.ocade_organization_groups FOR SELECT TO authenticated
  USING (public.ocade_org_role(organization_id) IS NOT NULL);

DROP POLICY IF EXISTS ocade_organization_group_members_read
  ON public.ocade_organization_group_members;
CREATE POLICY ocade_organization_group_members_read
  ON public.ocade_organization_group_members FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.ocade_organization_groups g
       WHERE g.id = group_id AND public.ocade_org_role(g.organization_id) IS NOT NULL
    )
  );

DROP POLICY IF EXISTS ocade_organization_events_admin_read ON public.ocade_organization_events;
CREATE POLICY ocade_organization_events_admin_read
  ON public.ocade_organization_events FOR SELECT TO authenticated
  USING (public.ocade_org_can_administer(organization_id));

GRANT SELECT ON TABLE public.ocade_organizations TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_members TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_invites TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_groups TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_group_members TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_events TO authenticated;
GRANT ALL ON TABLE public.ocade_organizations TO service_role;
GRANT ALL ON TABLE public.ocade_organization_members TO service_role;
GRANT ALL ON TABLE public.ocade_organization_invites TO service_role;
GRANT ALL ON TABLE public.ocade_organization_groups TO service_role;
GRANT ALL ON TABLE public.ocade_organization_group_members TO service_role;
GRANT ALL ON TABLE public.ocade_organization_events TO service_role;

CREATE OR REPLACE FUNCTION public.ocade_create_organization(p_name text, p_slug text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'An organization belongs to an account.';
  END IF;

  INSERT INTO public.ocade_organizations (name, slug, created_by)
  VALUES (trim(p_name), lower(trim(p_slug)), auth.uid())
  RETURNING id INTO new_id;

  INSERT INTO public.ocade_organization_members (organization_id, user_id, role)
  VALUES (new_id, auth.uid(), 'owner');

  PERFORM public.ocade_record_organization_event(
    new_id, 'organization.created', auth.uid(), jsonb_build_object('slug', lower(trim(p_slug)))
  );

  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_invite_to_organization(
  p_organization_id uuid,
  p_email text,
  p_role text,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalised text := lower(trim(p_email));
  invite_id uuid;
BEGIN
  IF NOT public.ocade_org_can_administer(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may invite people to this organization.';
  END IF;
  IF p_role = 'owner' AND NOT public.ocade_org_is_owner(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner may invite another owner.';
  END IF;
  IF p_expires_at <= now() THEN
    RAISE EXCEPTION 'An invitation must expire in the future.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.ocade_organization_members m
      JOIN auth.users u ON u.id = m.user_id
     WHERE m.organization_id = p_organization_id AND lower(u.email) = normalised
  ) THEN
    RAISE EXCEPTION 'That person is already in this organization.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ocade_organization_invites
     WHERE organization_id = p_organization_id
       AND email = normalised
       AND accepted_at IS NULL
       AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'That address already has an open invitation. Resend it instead.';
  END IF;

  INSERT INTO public.ocade_organization_invites
    (organization_id, email, role, token_hash, invited_by, expires_at)
  VALUES
    (p_organization_id, normalised, p_role, p_token_hash, auth.uid(), p_expires_at)
  RETURNING id INTO invite_id;

  PERFORM public.ocade_record_organization_event(
    p_organization_id, 'invite.sent', NULL,
    jsonb_build_object('invite_id', invite_id, 'email', normalised, 'role', p_role)
  );

  RETURN invite_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_accept_organization_invite(p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  invite public.ocade_organization_invites;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to accept an invitation.';
  END IF;

  SELECT * INTO invite
    FROM public.ocade_organization_invites
   WHERE token_hash = p_token_hash
   FOR UPDATE;

  IF invite.id IS NULL THEN
    RAISE EXCEPTION 'That invitation link is not valid.';
  END IF;
  IF invite.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'That invitation was withdrawn.';
  END IF;
  IF invite.accepted_at IS NOT NULL THEN
    IF invite.accepted_by = auth.uid() THEN
      RETURN invite.organization_id;
    END IF;
    RAISE EXCEPTION 'That invitation has already been used.';
  END IF;
  IF invite.expires_at <= now() THEN
    RAISE EXCEPTION 'That invitation has expired. Ask for a new one.';
  END IF;

  INSERT INTO public.ocade_organization_members
    (organization_id, user_id, role, invited_by)
  VALUES
    (invite.organization_id, auth.uid(), invite.role, invite.invited_by)
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  UPDATE public.ocade_organization_invites
     SET accepted_at = now(), accepted_by = auth.uid()
   WHERE id = invite.id;

  PERFORM public.ocade_record_organization_event(
    invite.organization_id, 'invite.accepted', auth.uid(),
    jsonb_build_object('invite_id', invite.id, 'role', invite.role)
  );

  RETURN invite.organization_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_revoke_organization_invite(p_invite_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected integer;
  owning_org uuid;
BEGIN
  UPDATE public.ocade_organization_invites
     SET revoked_at = now(), revoked_by = auth.uid()
   WHERE id = p_invite_id
     AND accepted_at IS NULL
     AND revoked_at IS NULL
     AND public.ocade_org_can_administer(organization_id)
  RETURNING organization_id INTO owning_org;
  GET DIAGNOSTICS affected = ROW_COUNT;

  IF affected > 0 THEN
    PERFORM public.ocade_record_organization_event(
      owning_org, 'invite.revoked', NULL, jsonb_build_object('invite_id', p_invite_id)
    );
  END IF;
  RETURN affected;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_resend_organization_invite(
  p_invite_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_organization_invites;
BEGIN
  SELECT * INTO target
    FROM public.ocade_organization_invites WHERE id = p_invite_id FOR UPDATE;
  IF target.id IS NULL THEN
    RAISE EXCEPTION 'That invitation no longer exists.';
  END IF;
  IF NOT public.ocade_org_can_administer(target.organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may resend an invitation.';
  END IF;
  IF target.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'That invitation has already been accepted.';
  END IF;
  IF target.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'That invitation was withdrawn. Send a new one.';
  END IF;
  IF p_expires_at <= now() THEN
    RAISE EXCEPTION 'An invitation must expire in the future.';
  END IF;

  UPDATE public.ocade_organization_invites
     SET token_hash = p_token_hash, expires_at = p_expires_at
   WHERE id = p_invite_id;

  PERFORM public.ocade_record_organization_event(
    target.organization_id, 'invite.resent', NULL,
    jsonb_build_object('invite_id', p_invite_id, 'email', target.email)
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_org_active_owners(p_organization_id uuid, p_excluding uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::integer
    FROM public.ocade_organization_members
   WHERE organization_id = p_organization_id
     AND role = 'owner'
     AND state = 'active'
     AND (p_excluding IS NULL OR id <> p_excluding)
$$;

CREATE OR REPLACE FUNCTION public.ocade_set_organization_member_role(
  p_member_id uuid,
  p_role text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_organization_members;
  caller_role text;
BEGIN
  SELECT * INTO target FROM public.ocade_organization_members WHERE id = p_member_id FOR UPDATE;
  IF target.id IS NULL THEN RAISE EXCEPTION 'That person is not in this organization.'; END IF;

  caller_role := public.ocade_org_role(target.organization_id);
  IF caller_role IS NULL OR caller_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only an owner or admin may change a role.';
  END IF;

  IF (p_role = 'owner' OR target.role = 'owner') AND caller_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only an owner may change an owner''s role.';
  END IF;
  IF target.role = 'owner' AND p_role <> 'owner'
     AND public.ocade_org_active_owners(target.organization_id, target.id) = 0 THEN
    RAISE EXCEPTION 'This is the last owner. Make somebody else an owner first.';
  END IF;

  IF target.role = p_role THEN RETURN 0; END IF;

  UPDATE public.ocade_organization_members
     SET role = p_role, updated_at = now()
   WHERE id = p_member_id;

  PERFORM public.ocade_record_organization_event(
    target.organization_id, 'member.role_changed', target.user_id,
    jsonb_build_object('from', target.role, 'to', p_role)
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_set_organization_member_state(
  p_member_id uuid,
  p_state text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_organization_members;
BEGIN
  SELECT * INTO target FROM public.ocade_organization_members WHERE id = p_member_id FOR UPDATE;
  IF target.id IS NULL THEN RAISE EXCEPTION 'That person is not in this organization.'; END IF;
  IF NOT public.ocade_org_can_administer(target.organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may deactivate a member.';
  END IF;
  IF target.role = 'owner' AND NOT public.ocade_org_is_owner(target.organization_id) THEN
    RAISE EXCEPTION 'Only an owner may deactivate an owner.';
  END IF;
  IF p_state = 'deactivated' AND target.role = 'owner'
     AND public.ocade_org_active_owners(target.organization_id, target.id) = 0 THEN
    RAISE EXCEPTION 'This is the last active owner.';
  END IF;

  IF target.state = p_state THEN RETURN 0; END IF;

  UPDATE public.ocade_organization_members
     SET state = p_state, updated_at = now()
   WHERE id = p_member_id;

  PERFORM public.ocade_record_organization_event(
    target.organization_id,
    CASE WHEN p_state = 'deactivated' THEN 'member.deactivated' ELSE 'member.reactivated' END,
    target.user_id,
    '{}'::jsonb
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_remove_organization_member(p_member_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_organization_members;
BEGIN
  SELECT * INTO target FROM public.ocade_organization_members WHERE id = p_member_id FOR UPDATE;
  IF target.id IS NULL THEN RETURN 0; END IF;
  IF NOT public.ocade_org_can_administer(target.organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may remove a member.';
  END IF;
  IF target.role = 'owner' AND NOT public.ocade_org_is_owner(target.organization_id) THEN
    RAISE EXCEPTION 'Only an owner may remove an owner.';
  END IF;
  IF target.role = 'owner'
     AND public.ocade_org_active_owners(target.organization_id, target.id) = 0 THEN
    RAISE EXCEPTION 'This is the last owner. Transfer ownership first.';
  END IF;

  DELETE FROM public.ocade_organization_members WHERE id = p_member_id;

  PERFORM public.ocade_record_organization_event(
    target.organization_id, 'member.removed', target.user_id,
    jsonb_build_object('role', target.role)
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_transfer_organization_ownership(
  p_organization_id uuid,
  p_to_user_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recipient public.ocade_organization_members;
BEGIN
  IF NOT public.ocade_org_is_owner(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner may transfer ownership.';
  END IF;
  IF p_to_user_id = auth.uid() THEN
    RAISE EXCEPTION 'You already own this organization.';
  END IF;

  SELECT * INTO recipient
    FROM public.ocade_organization_members
   WHERE organization_id = p_organization_id AND user_id = p_to_user_id
   FOR UPDATE;
  IF recipient.id IS NULL THEN
    RAISE EXCEPTION 'That person is not in this organization.';
  END IF;
  IF recipient.state <> 'active' THEN
    RAISE EXCEPTION 'A deactivated member cannot become the owner.';
  END IF;

  UPDATE public.ocade_organization_members
     SET role = 'owner', updated_at = now()
   WHERE id = recipient.id;

  UPDATE public.ocade_organization_members
     SET role = 'admin', updated_at = now()
   WHERE organization_id = p_organization_id AND user_id = auth.uid();

  PERFORM public.ocade_record_organization_event(
    p_organization_id, 'ownership.transferred', p_to_user_id,
    jsonb_build_object('from', auth.uid())
  );

  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_create_organization_group(
  p_organization_id uuid,
  p_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  group_id uuid;
BEGIN
  IF NOT public.ocade_org_can_administer(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may create a group.';
  END IF;

  INSERT INTO public.ocade_organization_groups (organization_id, name)
  VALUES (p_organization_id, trim(p_name))
  RETURNING id INTO group_id;

  PERFORM public.ocade_record_organization_event(
    p_organization_id, 'group.created', NULL,
    jsonb_build_object('group_id', group_id, 'name', trim(p_name))
  );
  RETURN group_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_delete_organization_group(p_group_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_organization_groups;
BEGIN
  SELECT * INTO target FROM public.ocade_organization_groups WHERE id = p_group_id FOR UPDATE;
  IF target.id IS NULL THEN RETURN 0; END IF;
  IF NOT public.ocade_org_can_administer(target.organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may delete a group.';
  END IF;

  DELETE FROM public.ocade_organization_groups WHERE id = p_group_id;

  PERFORM public.ocade_record_organization_event(
    target.organization_id, 'group.deleted', NULL,
    jsonb_build_object('group_id', p_group_id, 'name', target.name)
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_set_organization_group_membership(
  p_group_id uuid,
  p_member_id uuid,
  p_present boolean
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  group_org uuid;
  member_org uuid;
  member_user uuid;
  affected integer;
BEGIN
  SELECT organization_id INTO group_org
    FROM public.ocade_organization_groups WHERE id = p_group_id;
  SELECT organization_id, user_id INTO member_org, member_user
    FROM public.ocade_organization_members WHERE id = p_member_id;

  IF group_org IS NULL OR member_org IS NULL THEN
    RAISE EXCEPTION 'That group or member no longer exists.';
  END IF;
  IF group_org <> member_org THEN
    RAISE EXCEPTION 'That member is not in this group''s organization.';
  END IF;
  IF NOT public.ocade_org_can_administer(group_org) THEN
    RAISE EXCEPTION 'Only an owner or admin may change group membership.';
  END IF;

  IF p_present THEN
    INSERT INTO public.ocade_organization_group_members (group_id, member_id)
    VALUES (p_group_id, p_member_id)
    ON CONFLICT (group_id, member_id) DO NOTHING;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected > 0 THEN
      PERFORM public.ocade_record_organization_event(
        group_org, 'group.member_added', member_user,
        jsonb_build_object('group_id', p_group_id)
      );
    END IF;
  ELSE
    DELETE FROM public.ocade_organization_group_members
     WHERE group_id = p_group_id AND member_id = p_member_id;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected > 0 THEN
      PERFORM public.ocade_record_organization_event(
        group_org, 'group.member_removed', member_user,
        jsonb_build_object('group_id', p_group_id)
      );
    END IF;
  END IF;

  RETURN affected;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_rename_organization(
  p_organization_id uuid,
  p_name text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  previous text;
BEGIN
  IF NOT public.ocade_org_can_administer(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner or admin may rename this organization.';
  END IF;

  UPDATE public.ocade_organizations
     SET name = trim(p_name), updated_at = now()
   WHERE id = p_organization_id
  RETURNING name INTO previous;
  IF previous IS NULL THEN RETURN 0; END IF;

  PERFORM public.ocade_record_organization_event(
    p_organization_id, 'organization.renamed', NULL,
    jsonb_build_object('name', trim(p_name))
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_delete_organization(
  p_organization_id uuid,
  p_typed_name text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_organizations;
BEGIN
  SELECT * INTO target FROM public.ocade_organizations WHERE id = p_organization_id FOR UPDATE;
  IF target.id IS NULL THEN RETURN 0; END IF;
  IF NOT public.ocade_org_is_owner(p_organization_id) THEN
    RAISE EXCEPTION 'Only an owner may delete this organization.';
  END IF;
  IF p_typed_name IS DISTINCT FROM target.name THEN
    RAISE EXCEPTION 'Type the organization name exactly to confirm.';
  END IF;

  DELETE FROM public.ocade_organizations WHERE id = p_organization_id;
  RETURN 1;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_org_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_org_can_administer(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_org_is_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_create_organization(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_invite_to_organization(uuid, text, text, text, timestamptz)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_accept_organization_invite(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_revoke_organization_invite(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_set_organization_member_role(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_set_organization_member_state(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_remove_organization_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_transfer_organization_ownership(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_org_active_owners(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_resend_organization_invite(uuid, text, timestamptz)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_create_organization_group(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_delete_organization_group(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_set_organization_group_membership(uuid, uuid, boolean)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_rename_organization(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_delete_organization(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ocade_record_organization_event(uuid, text, uuid, jsonb)
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.ocade_org_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_org_can_administer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_org_is_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_create_organization(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_invite_to_organization(uuid, text, text, text, timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_accept_organization_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_organization_invite(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_set_organization_member_role(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_set_organization_member_state(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_remove_organization_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_transfer_organization_ownership(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_resend_organization_invite(uuid, text, timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_create_organization_group(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_delete_organization_group(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_set_organization_group_membership(uuid, uuid, boolean)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_rename_organization(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_delete_organization(uuid, text) TO authenticated;