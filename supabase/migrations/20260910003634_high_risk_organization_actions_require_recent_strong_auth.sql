-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910003634
-- name: high_risk_organization_actions_require_recent_strong_auth
-- ---- BEGIN STATEMENTS ----
CREATE OR REPLACE FUNCTION public.ocade_recent_proof_window()
RETURNS interval
LANGUAGE sql
IMMUTABLE
AS $$ SELECT interval '10 minutes' $$;

CREATE OR REPLACE FUNCTION public.ocade_session_has_verified_factor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.mfa_factors
     WHERE user_id = auth.uid()
       AND status = 'verified'
  )
$$;

CREATE OR REPLACE FUNCTION public.ocade_session_last_proof_at()
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT max(to_timestamp((entry ->> 'timestamp')::double precision))
    FROM jsonb_array_elements(
           CASE jsonb_typeof(auth.jwt() -> 'amr')
             WHEN 'array' THEN auth.jwt() -> 'amr'
             ELSE '[]'::jsonb
           END
         ) AS entry
   WHERE jsonb_typeof(entry -> 'timestamp') = 'number'
$$;

CREATE OR REPLACE FUNCTION public.ocade_require_recent_strong_auth(p_action text)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  session_aal text := auth.jwt() ->> 'aal';
  enrolled boolean := public.ocade_session_has_verified_factor();
  proved_at timestamptz := public.ocade_session_last_proof_at();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in before %.', p_action
      USING ERRCODE = 'PT403', DETAIL = 'authentication_required';
  END IF;

  IF enrolled AND COALESCE(session_aal, 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION
      'Confirm the code from your authenticator app before %. It only takes a moment and it stops somebody who finds this browser open from doing it instead.',
      p_action
      USING ERRCODE = 'PT403', DETAIL = 'factor_required';
  END IF;

  IF proved_at IS NULL
     OR proved_at > now()
     OR now() - proved_at > public.ocade_recent_proof_window() THEN
    RAISE EXCEPTION
      'Confirm it is you before %. This is asked for anything that could lock somebody out of their work, however long you have been signed in.',
      p_action
      USING ERRCODE = 'PT403', DETAIL = 'reauthentication_required';
  END IF;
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
  PERFORM public.ocade_require_recent_strong_auth('deleting this organization');

  DELETE FROM public.ocade_organizations WHERE id = p_organization_id;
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
  PERFORM public.ocade_require_recent_strong_auth('handing this organization to somebody else');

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
  PERFORM public.ocade_require_recent_strong_auth('changing what this person may do');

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
  PERFORM public.ocade_require_recent_strong_auth('removing this person from the organization');

  DELETE FROM public.ocade_organization_members WHERE id = p_member_id;

  PERFORM public.ocade_record_organization_event(
    target.organization_id, 'member.removed', target.user_id,
    jsonb_build_object('role', target.role)
  );
  RETURN 1;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_recent_proof_window() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_session_has_verified_factor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_session_last_proof_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_require_recent_strong_auth(text) FROM PUBLIC, anon, authenticated;