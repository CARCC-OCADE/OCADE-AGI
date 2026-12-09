-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260919104818
-- name: device_revocation_is_not_client_writable
-- ---- BEGIN STATEMENTS ----
-- REMOVING A DEVICE MUST NOT BE UNDOABLE BY THE ACCOUNT THAT OWNS IT.
--
-- `authenticated` held INSERT, UPDATE and DELETE on `devices` and INSERT and
-- UPDATE on `browser_grants`, and both policies tested ownership and nothing
-- else. Row-level security decides WHICH ROWS a role may write, never WHICH
-- COLUMNS, so an account could clear its own revoked row's `revoked_at`
-- straight through the Data API and re-admit a browser it had removed.
--
-- Registration is `register_browser_device_for_current_user` and removal is
-- `revoke_device_for_current_user`; both are SECURITY DEFINER, both check
-- `auth.uid()`, and the cap trigger runs inside the first. The client only ever
-- READS these tables, so SELECT is all it keeps.
--
-- THE CAP WAS ALSO SERIALISED BY THE WRONG KEY: the advisory lock included the
-- browser install id, so two DIFFERENT browsers of one account took different
-- locks and both could claim the last slot. It locks per account and kind now.

REVOKE INSERT, UPDATE, DELETE ON public.devices FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.browser_grants FROM authenticated;

-- Removal was made SECURITY INVOKER in 20260824112646 precisely BECAUSE the
-- caller already held UPDATE on both tables. With the grants gone it is the
-- opposite: this function is the only way an account can remove one of its
-- devices, so it needs the rights the caller no longer has. It scopes every
-- statement to `auth.uid()` itself, which is what makes that safe.
ALTER FUNCTION public.revoke_device_for_current_user(UUID) SECURITY DEFINER;

DROP POLICY IF EXISTS "devices_self_all" ON public.devices;
DROP POLICY IF EXISTS "devices_self_read" ON public.devices;
CREATE POLICY "devices_self_read" ON public.devices
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "own grants" ON public.browser_grants;
CREATE POLICY "own grants" ON public.browser_grants
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.register_browser_device_for_current_user(
  _browser_install_id TEXT,
  _kind public.device_kind,
  _name TEXT,
  _origin TEXT,
  _user_agent TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid UUID := auth.uid();
  _device_id UUID;
  _revoked BOOLEAN;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = 'invalid_authorization_specification';
  END IF;
  IF _browser_install_id IS NULL OR length(_browser_install_id) = 0
     OR length(_browser_install_id) > 200 THEN
    RAISE EXCEPTION 'browser_install_id required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Serialise every registration this account makes for this KIND of device,
  -- because that is the scope the cap counts.
  PERFORM pg_advisory_xact_lock(hashtextextended(_uid::text || ':' || _kind::text, 0));

  SELECT g.device_id, (g.revoked_at IS NOT NULL OR d.revoked_at IS NOT NULL)
    INTO _device_id, _revoked
    FROM public.browser_grants AS g
    LEFT JOIN public.devices AS d ON d.id = g.device_id AND d.user_id = _uid
   WHERE g.user_id = _uid
     AND g.browser_install_id = _browser_install_id
   ORDER BY g.created_at DESC
   LIMIT 1;

  IF _device_id IS NOT NULL THEN
    IF _revoked THEN RETURN NULL; END IF;
    UPDATE public.browser_grants
       SET last_seen_at = now()
     WHERE user_id = _uid
       AND device_id = _device_id
       AND browser_install_id = _browser_install_id;
    UPDATE public.devices SET last_active_at = now() WHERE id = _device_id AND user_id = _uid;
    RETURN _device_id;
  END IF;

  INSERT INTO public.devices (user_id, kind, name, user_agent)
  VALUES (_uid, _kind, left(COALESCE(_name, 'Browser'), 200), left(_user_agent, 500))
  RETURNING id INTO _device_id;

  INSERT INTO public.browser_grants (user_id, device_id, browser_install_id, origin, user_agent)
  VALUES (_uid, _device_id, _browser_install_id, left(_origin, 500), left(_user_agent, 500));

  RETURN _device_id;
END;
$$;

REVOKE ALL ON FUNCTION public.register_browser_device_for_current_user(
  TEXT, public.device_kind, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_browser_device_for_current_user(
  TEXT, public.device_kind, TEXT, TEXT, TEXT
) TO authenticated;