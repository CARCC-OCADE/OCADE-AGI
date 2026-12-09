-- Snapshot of public-schema SECURITY DEFINER functions, production project sazhgaisyhkdbrooycdv
-- (read-only pg_get_functiondef output; not a deployment). One header per function:
--   auth.uid()      = the body contains the text auth.uid()
--   ocade_staff_can = the body contains the text ocade_staff_can

-- ==== public.enforce_device_cap() [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.enforce_device_cap()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  active_count INT;
  cap INT := 2;
BEGIN
  IF NEW.revoked_at IS NOT NULL THEN RETURN NEW; END IF;
  SELECT COUNT(*) INTO active_count
    FROM public.devices
    WHERE user_id = NEW.user_id
      AND kind = NEW.kind
      AND revoked_at IS NULL
      AND id <> NEW.id;
  IF active_count >= cap THEN
    RAISE EXCEPTION 'Device cap reached for kind %: maximum % active per account. Revoke a device to add a new one.', NEW.kind, cap
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$

-- ==== public.handle_new_user() [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url, email, phone, created_at)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(COALESCE(NEW.email, ''), '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.email,
    NEW.phone,
    NEW.created_at
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone);

  INSERT INTO public.user_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$function$

-- ==== public.has_role(_user_id uuid, _role app_role) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND _user_id IS DISTINCT FROM auth.uid() THEN false
    WHEN _role = 'admin'::public.app_role THEN EXISTS (
      SELECT 1 FROM public.ocade_staff
       WHERE user_id = _user_id AND role IN ('primary_owner', 'backup_owner', 'admin')
         AND (auth.uid() IS NULL OR role = 'primary_owner'
              OR COALESCE(auth.jwt() ->> 'aal', '') = 'aal2')
    ) AND (auth.uid() IS NULL OR NOT public.ocade_factor_added_since_sign_in())
    ELSE EXISTS (
      SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
    )
  END;
$function$

-- ==== public.ocade_account_unlimited(target_user uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_account_unlimited(target_user uuid)
 RETURNS TABLE(why text, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT u.why, u.ends_at FROM private.ocade_usage_unlimited(target_user) AS u $function$

-- ==== public.ocade_active_entitlement_grant(target_user uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_active_entitlement_grant(target_user uuid)
 RETURNS TABLE(tier text, starts_at timestamp with time zone, ends_at timestamp with time zone, reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT g.tier, g.starts_at, g.ends_at, g.reason
    FROM public.ocade_entitlement_grants g
   WHERE g.user_id = target_user
     AND g.revoked_at IS NULL
     AND g.starts_at <= now()
     AND g.ends_at > now()
   ORDER BY CASE g.tier WHEN 'max' THEN 2 ELSE 1 END DESC, g.ends_at DESC
   LIMIT 1;
$function$

-- ==== public.ocade_admin_remove_device(device uuid, remove_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_admin_remove_device(device uuid, remove_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  owner_id uuid;
BEGIN
  IF NOT private.ocade_staff_has('devices.manage') THEN
    RAISE EXCEPTION 'Only support admins may remove a device.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Removing a device needs a recent second factor.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('removing a device');
  IF remove_reason IS NULL OR length(btrim(remove_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.jarvis_devices
     SET revoked_at = now(), public_key = NULL
   WHERE id = device AND revoked_at IS NULL
  RETURNING user_id INTO owner_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.jarvis_tasks
     SET status = 'stopped', blocker = 'The device was removed.'
   WHERE device_id = device AND status IN ('running', 'waiting', 'taken_over');
  UPDATE public.jarvis_activity
     SET status = 'cancelled', completed_at = now()
   WHERE device_id = device AND status IN ('queued', 'needs_confirmation', 'claimed');

  INSERT INTO public.ocade_admin_actions (actor, target_user, action, subject, reason)
  VALUES ((SELECT auth.uid()), owner_id, 'remove_device', device, btrim(remove_reason));
  RETURN true;
END;
$function$

-- ==== public.ocade_bootstrap_primary_owner(p_email text) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_bootstrap_primary_owner(p_email text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.ocade_staff WHERE role = 'primary_owner') THEN
    RAISE EXCEPTION 'OCADE already has a Primary Owner.' USING ERRCODE = '42501';
  END IF;
  SELECT u.id INTO v_user FROM auth.users AS u
   WHERE lower(u.email) = lower(btrim(p_email)) AND u.email_confirmed_at IS NOT NULL
   LIMIT 1;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'No verified account uses that address.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ocade_staff (user_id, role)
  VALUES (v_user, 'primary_owner')
  ON CONFLICT (user_id) DO UPDATE SET role = 'primary_owner', denied = '{}', updated_at = now();
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (NULL, v_user, 'owner_bootstrap', 'Primary Owner named by the service operator.');
  RETURN v_user;
END;
$function$

-- ==== public.ocade_case_close(p_case uuid, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_case_close(p_case uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_customer uuid;
BEGIN
  PERFORM private.ocade_staff_require('cases.manage', 'close a support case');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ocade_support_cases SET closed_at = now()
   WHERE id = p_case AND closed_at IS NULL
  RETURNING customer INTO v_customer;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.ocade_admin_actions (actor, target_user, subject, action, reason)
  VALUES (auth.uid(), v_customer, p_case, 'case_close', btrim(p_reason));
  RETURN true;
END;
$function$

-- ==== public.ocade_case_messages(p_case uuid, p_conversation uuid) [function] | auth.uid(): yes | ocade_staff_can: yes ====
CREATE OR REPLACE FUNCTION public.ocade_case_messages(p_case uuid, p_conversation uuid)
 RETURNS TABLE(role text, content text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_customer uuid;
BEGIN
  IF NOT public.ocade_staff_can('cases.read') THEN
    RAISE EXCEPTION 'Not found' USING ERRCODE = '42501';
  END IF;
  SELECT c.customer INTO v_customer FROM public.ocade_support_cases AS c
   WHERE c.id = p_case AND c.closed_at IS NULL AND c.expires_at > now();
  IF v_customer IS NULL THEN
    RAISE EXCEPTION 'This case is closed or has expired.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ocade_conversations AS v
                  WHERE v.id = p_conversation AND v.user_id = v_customer) THEN
    RAISE EXCEPTION 'Not found' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.ocade_admin_actions (actor, target_user, subject, action, reason)
  VALUES (auth.uid(), v_customer, p_case, 'case_read', 'Read a conversation under an open case.');
  RETURN QUERY
    SELECT m.role, m.content, m.created_at FROM public.ocade_messages AS m
     WHERE m.conversation_id = p_conversation AND m.user_id = v_customer
     ORDER BY m.created_at
     LIMIT 500;
END;
$function$

-- ==== public.ocade_case_open(p_customer uuid, p_reason text, p_hours integer) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_case_open(p_customer uuid, p_reason text, p_hours integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_case uuid;
BEGIN
  PERFORM private.ocade_staff_require('cases.manage', 'open a support case');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  IF p_hours IS NULL OR p_hours < 1 OR p_hours > 72 THEN
    RAISE EXCEPTION 'A case lasts between 1 and 72 hours.' USING ERRCODE = '22023';
  END IF;
  IF p_customer = auth.uid() THEN
    RAISE EXCEPTION 'A case is about somebody else''s account.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ocade_support_cases (customer, opened_by, reason, expires_at)
  VALUES (p_customer, auth.uid(), btrim(p_reason), now() + make_interval(hours => p_hours))
  RETURNING id INTO v_case;
  INSERT INTO public.ocade_admin_actions (actor, target_user, subject, action, reason)
  VALUES (auth.uid(), p_customer, v_case, 'case_open', btrim(p_reason));
  RETURN v_case;
END;
$function$

-- ==== public.ocade_cleanup_provider_secret() [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_cleanup_provider_secret()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from vault.secrets where id = old.secret_id;
  return null;
end;
$function$

-- ==== public.ocade_consume_mfa_recovery_code(p_user_id uuid, p_code_hash text, p_max_failures integer, p_window_seconds integer, p_lock_seconds integer) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_consume_mfa_recovery_code(p_user_id uuid, p_code_hash text, p_max_failures integer DEFAULT 5, p_window_seconds integer DEFAULT 900, p_lock_seconds integer DEFAULT 900)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_attempts public.ocade_mfa_recovery_attempts%ROWTYPE;
  v_code_id uuid;
BEGIN
  INSERT INTO public.ocade_mfa_recovery_attempts (user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_attempts
    FROM public.ocade_mfa_recovery_attempts
    WHERE user_id = p_user_id
    FOR UPDATE;

  IF v_attempts.locked_until IS NOT NULL AND v_attempts.locked_until > now() THEN
    RETURN 'locked';
  END IF;

  IF v_attempts.window_started_at < now() - make_interval(secs => p_window_seconds) THEN
    UPDATE public.ocade_mfa_recovery_attempts
      SET failed_count = 0, window_started_at = now(), locked_until = NULL
      WHERE user_id = p_user_id;
    v_attempts.failed_count := 0;
  END IF;

  SELECT id INTO v_code_id
    FROM public.ocade_mfa_recovery_codes
    WHERE user_id = p_user_id
      AND code_hash = p_code_hash
      AND used_at IS NULL
    FOR UPDATE;

  IF v_code_id IS NULL THEN
    UPDATE public.ocade_mfa_recovery_attempts
      SET failed_count = v_attempts.failed_count + 1,
          locked_until = CASE
            WHEN v_attempts.failed_count + 1 >= p_max_failures
              THEN now() + make_interval(secs => p_lock_seconds)
            ELSE locked_until
          END
      WHERE user_id = p_user_id;

    IF v_attempts.failed_count + 1 >= p_max_failures THEN
      RETURN 'locked';
    END IF;
    RETURN 'rejected';
  END IF;

  UPDATE public.ocade_mfa_recovery_codes
    SET used_at = now()
    WHERE id = v_code_id;

  DELETE FROM public.ocade_mfa_recovery_attempts WHERE user_id = p_user_id;

  RETURN 'consumed';
END;
$function$

-- ==== public.ocade_count_mfa_recovery_codes(p_user_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_count_mfa_recovery_codes(p_user_id uuid)
 RETURNS TABLE(remaining integer, total integer, generated_at timestamp with time zone)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    COUNT(*) FILTER (WHERE used_at IS NULL)::integer AS remaining,
    COUNT(*)::integer AS total,
    MAX(created_at) AS generated_at
  FROM public.ocade_mfa_recovery_codes
  WHERE user_id = p_user_id;
$function$

-- ==== public.ocade_delete_provider_key(p_user_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_delete_provider_key(p_user_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from public.ocade_provider_credentials where user_id = p_user_id;
$function$

-- ==== public.ocade_factor_added_since_sign_in(p_unverified_too boolean) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_factor_added_since_sign_in(p_unverified_too boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM auth.sessions AS s
      JOIN auth.mfa_factors AS f ON f.user_id = s.user_id
     WHERE s.id = NULLIF(auth.jwt() ->> 'session_id', '')::uuid
       AND s.user_id = auth.uid()
       AND (p_unverified_too OR f.status = 'verified')
       AND f.created_at > s.created_at
  );
$function$

-- ==== public.ocade_grant_entitlement(target_user uuid, grant_tier text, grant_reason text, days integer) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_grant_entitlement(target_user uuid, grant_tier text, grant_reason text, days integer DEFAULT 30)
 RETURNS ocade_entitlement_grants
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  created public.ocade_entitlement_grants;
BEGIN
  IF NOT private.ocade_staff_has('grants.manage') THEN
    RAISE EXCEPTION 'Only support admins may grant an entitlement.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Granting an entitlement needs a recent second factor.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('granting access');

  IF days IS NULL OR days < 1 OR days > 366 THEN
    RAISE EXCEPTION 'A grant runs for between 1 and 366 days.' USING ERRCODE = '22023';
  END IF;

  /*
   * NOBODY GRANTS THEMSELVES. An admin who needs Pro on their own account asks
   * another admin, exactly as they would for any other privileged change, and
   * the record then shows two people rather than one.
   */
  IF target_user = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'An entitlement cannot be granted to the account granting it.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.ocade_entitlement_grants (user_id, granted_by, tier, reason, ends_at)
  VALUES (target_user, (SELECT auth.uid()), grant_tier, grant_reason,
          now() + make_interval(days => days))
  RETURNING * INTO created;

  RETURN created;
END;
$function$

-- ==== public.ocade_grant_unlimited(p_user uuid, p_until timestamp with time zone, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_grant_unlimited(p_user uuid, p_until timestamp with time zone, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reason text := private.ocade_require_reason(p_reason);
  v_id uuid;
BEGIN
  PERFORM private.ocade_owner_require('give unlimited use');
  IF p_user = auth.uid() THEN
    RAISE EXCEPTION 'Nobody grants themselves.' USING ERRCODE = '42501';
  END IF;
  IF private.ocade_staff_role_of(p_user) IN ('primary_owner', 'backup_owner') THEN
    RAISE EXCEPTION 'An owner already has unlimited use.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'No such account.' USING ERRCODE = 'P0002';
  END IF;
  IF p_until IS NOT NULL
     AND (p_until < now() + interval '5 minutes' OR p_until > now() + interval '3660 days') THEN
    RAISE EXCEPTION 'End it between five minutes and ten years from now, or not at all.'
      USING ERRCODE = '22023';
  END IF;
  UPDATE public.ocade_unlimited_grants
     SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'Replaced by a new grant.'
   WHERE user_id = p_user AND revoked_at IS NULL;
  INSERT INTO public.ocade_unlimited_grants (user_id, granted_by, reason, ends_at)
  VALUES (p_user, auth.uid(), v_reason, p_until)
  RETURNING id INTO v_id;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, 'unlimited_granted',
          v_reason || CASE WHEN p_until IS NULL THEN ' (until revoked)'
                           ELSE ' (until ' || to_char(p_until AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC)' END);
  RETURN v_id;
END;
$function$

-- ==== public.ocade_list_account_sessions(p_user_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_list_account_sessions(p_user_id uuid)
 RETURNS TABLE(session_id uuid, created_at timestamp with time zone, last_seen_at timestamp with time zone, expires_at timestamp with time zone, assurance text, user_agent text, ip_address text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'auth', 'public'
AS $function$
  SELECT
    s.id,
    s.created_at,
    COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at),
    s.not_after,
    s.aal::text,
    s.user_agent,
    host(s.ip)
  FROM auth.sessions s
  WHERE s.user_id = p_user_id
  ORDER BY COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at) DESC;
$function$

-- ==== public.ocade_mark_all_notifications_read() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_mark_all_notifications_read()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  affected integer;
BEGIN
  UPDATE public.ocade_notifications
     SET read_at = now()
   WHERE user_id = auth.uid()
     AND read_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$function$

-- ==== public.ocade_mark_notification_read(p_notification_id uuid) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_mark_notification_read(p_notification_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  affected integer;
BEGIN
  UPDATE public.ocade_notifications
     SET read_at = now()
   WHERE id = p_notification_id
     AND user_id = auth.uid()
     AND read_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$function$

-- ==== public.ocade_my_computers() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_my_computers()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();
begin
  if u is null then raise exception 'Authentication required' using errcode='insufficient_privilege';end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'platform',d.platform,
      'kind',d.kind,'softwareVersion',d.software_version,'createdAt',d.created_at,'lastSeenAt',d.last_seen_at,
      'revokedAt',d.revoked_at) order by d.created_at desc)
    from public.jarvis_devices d where d.user_id=u),'[]'::jsonb);
end;
$function$

-- ==== public.ocade_my_entitlement_grant() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_my_entitlement_grant()
 RETURNS TABLE(tier text, starts_at timestamp with time zone, ends_at timestamp with time zone, reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT g.tier, g.starts_at, g.ends_at, g.reason
    FROM public.ocade_active_entitlement_grant((SELECT auth.uid())) g;
$function$

-- ==== public.ocade_my_staff() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_my_staff()
 RETURNS TABLE(role text, permissions text[], second_factor boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT s.role,
         ARRAY(SELECT DISTINCT p FROM unnest(private.ocade_role_permissions(s.role) || s.granted) AS p
                WHERE NOT (p = ANY (s.denied)) ORDER BY p),
         COALESCE(auth.jwt() ->> 'aal', '') = 'aal2'
    FROM public.ocade_staff AS s
   WHERE s.user_id = auth.uid();
$function$

-- ==== public.ocade_my_usage() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_my_usage()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();p record;a timestamptz;ss timestamptz;ws timestamptz;
  chat numeric;work numeric;weekly numeric;offline numeric;windows jsonb;
begin
  if u is null then raise exception 'Authentication required' using errcode='insufficient_privilege';end if;
  select * into p from private.ocade_policy_for_user(u);
  if p.unlimited then return jsonb_build_object('plan',p.tier,'unlimited',true,'windows','[]'::jsonb);end if;
  select created_at into a from public.profiles where id=u;
  if a is null then raise exception 'Account unavailable';end if;
  ss:=a+floor(greatest(0,extract(epoch from(statement_timestamp()-a)))/23280)*interval '23280 seconds';
  ws:=a+floor(greatest(0,extract(epoch from(statement_timestamp()-a)))/604800)*interval '604800 seconds';
  select coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end)
    filter(where r.session_window_start=ss and r.surface='chat'),0),
    coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end)
    filter(where r.session_window_start=ss and r.surface='jarvis'),0),
    coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end)
    filter(where r.week_window_start=ws),0) into chat,work,weekly from public.ocade_generation_permits r
    where r.user_id=u and(r.status='succeeded' or(r.status='reserved' and r.expires_at>statement_timestamp()));
  select coalesce(sum(case when l.status in('pending_signature','active','preissued') and l.expires_at>statement_timestamp()
    then l.allocated_hundredths else l.consumed_hundredths end),0)into offline
    from public.ocade_device_usage_leases l where l.user_id=u and l.session_window_start=ss;
  if p.shared_session then windows:=jsonb_build_array(private.ocade_percentage_window('online_session',chat+work,p.chat_limit,ss+interval '388 minutes'));
  else windows:=jsonb_build_array(private.ocade_percentage_window('chat_session',chat,p.chat_limit,ss+interval '388 minutes'),
    private.ocade_percentage_window('work_session',work,p.work_limit,ss+interval '388 minutes'));end if;
  windows:=windows||jsonb_build_array(private.ocade_percentage_window('online_week',weekly,p.week_limit,ws+interval '7 days'),
    private.ocade_percentage_window('offline_session',offline,p.offline_limit,ss+interval '388 minutes'));
  return jsonb_build_object('plan',p.tier,'monthlyPriceInr',case when p.tier='pro' then 1888 else 0 end,
    'unlimited',false,'windows',windows);
end;
$function$

-- ==== public.ocade_owner_staff_limits() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_owner_staff_limits()
 RETURNS TABLE(user_id uuid, email text, role text, chat_session_limit integer, work_session_limit integer, shared_session_limit integer, weekly_limit integer, offline_session_limit integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not exists(select 1 from public.ocade_staff o where o.user_id=auth.uid()
    and o.role in ('primary_owner','backup_owner')) then
    raise exception 'Owner authorization required' using errcode='insufficient_privilege';
  end if;
  return query
    select s.user_id, a.email::text, s.role, l.chat_session_limit, l.work_session_limit,
           l.shared_session_limit, l.weekly_limit, l.offline_session_limit
      from public.ocade_staff s
      join auth.users a on a.id=s.user_id
      left join public.ocade_staff_usage_limits l on l.user_id=s.user_id
     where s.role not in ('primary_owner','backup_owner')
     order by a.email;
end;
$function$

-- ==== public.ocade_provider_key_metadata(p_user_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_provider_key_metadata(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select jsonb_build_object('configured', true, 'lastFour', last_four,
    'updatedAt', updated_at) from public.ocade_provider_credentials where user_id = p_user_id),
    '{"configured":false}'::jsonb);
$function$

-- ==== public.ocade_push_subscribe(p_endpoint text, p_p256dh text, p_auth text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_session uuid := NULLIF(auth.jwt() ->> 'session_id', '')::uuid;
  v_written integer;
BEGIN
  IF v_user IS NULL OR v_session IS NULL THEN
    RAISE EXCEPTION 'Sign in to turn on notifications.' USING ERRCODE = '42501';
  END IF;
  IF p_endpoint IS NULL OR length(p_endpoint) > 1000
     OR p_endpoint !~ '^(https://|http://127\.0\.0\.1:)'
     OR p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$'
     OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{16,32}$' THEN
    RAISE EXCEPTION 'That is not a browser''s notification address.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ocade_push_subscriptions (endpoint, user_id, session_id, p256dh, auth)
  VALUES (p_endpoint, v_user, v_session, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id,
        created_at = now(), failures = 0
    WHERE public.ocade_push_subscriptions.p256dh = EXCLUDED.p256dh
      AND public.ocade_push_subscriptions.auth = EXCLUDED.auth;
  GET DIAGNOSTICS v_written = ROW_COUNT;
  IF v_written = 0 THEN
    RAISE EXCEPTION 'That is not a browser''s notification address.' USING ERRCODE = '22023';
  END IF;
  -- Twenty browsers is plenty for one person; the oldest goes first.
  DELETE FROM public.ocade_push_subscriptions
   WHERE user_id = v_user
     AND endpoint NOT IN (SELECT endpoint FROM public.ocade_push_subscriptions
                           WHERE user_id = v_user ORDER BY created_at DESC LIMIT 20);
END;
$function$

-- ==== public.ocade_push_unsubscribe(p_endpoint text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_push_unsubscribe(p_endpoint text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  DELETE FROM public.ocade_push_subscriptions
   WHERE endpoint = p_endpoint AND user_id = auth.uid();
$function$

-- ==== public.ocade_read_provider_key(p_user_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_read_provider_key(p_user_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.decrypted_secret from vault.decrypted_secrets s
    join public.ocade_provider_credentials c on c.secret_id = s.id
    where c.user_id = p_user_id;
$function$

-- ==== public.ocade_read_service_controls() [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_read_service_controls()
 RETURNS SETOF ocade_service_controls
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
BEGIN
  IF NOT (private.ocade_staff_has('execution.manage') OR private.ocade_staff_has('health.read')) THEN
    RAISE EXCEPTION 'Only support admins may read service controls.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM public.ocade_service_controls ORDER BY key;
END;
$function$

-- ==== public.ocade_record_notification(p_user_id uuid, p_category text, p_title text, p_body text, p_deep_link text, p_idempotency_key text, p_delivery jsonb) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_record_notification(p_user_id uuid, p_category text, p_title text, p_body text, p_deep_link text, p_idempotency_key text, p_delivery jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  inserted uuid;
BEGIN
  INSERT INTO public.ocade_notifications
    (user_id, category, title, body, deep_link, idempotency_key, delivery)
  VALUES
    (p_user_id, p_category, p_title, COALESCE(p_body, ''), p_deep_link, p_idempotency_key,
     COALESCE(p_delivery, '{}'::jsonb))
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING id INTO inserted;

  IF inserted IS NULL THEN
    SELECT id INTO inserted
      FROM public.ocade_notifications
     WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key;
  END IF;

  RETURN inserted;
END;
$function$

-- ==== public.ocade_replace_mfa_recovery_codes(p_user_id uuid, p_code_hashes text[]) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_replace_mfa_recovery_codes(p_user_id uuid, p_code_hashes text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_generation integer;
  v_count integer;
BEGIN
  IF p_code_hashes IS NULL OR array_length(p_code_hashes, 1) IS NULL THEN
    RAISE EXCEPTION 'a recovery batch cannot be empty'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(MAX(generation), 0) + 1 INTO v_generation
    FROM public.ocade_mfa_recovery_codes WHERE user_id = p_user_id;

  DELETE FROM public.ocade_mfa_recovery_codes WHERE user_id = p_user_id;

  INSERT INTO public.ocade_mfa_recovery_codes (user_id, code_hash, generation)
    SELECT p_user_id, hash, v_generation FROM unnest(p_code_hashes) AS hash;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  DELETE FROM public.ocade_mfa_recovery_attempts WHERE user_id = p_user_id;

  RETURN v_count;
END;
$function$

-- ==== public.ocade_revoke_account_session(p_user_id uuid, p_session_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_revoke_account_session(p_user_id uuid, p_session_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'auth', 'public'
AS $function$
DECLARE
  v_removed integer;
BEGIN
  DELETE FROM auth.sessions
    WHERE id = p_session_id
      AND user_id = p_user_id;
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$function$

-- ==== public.ocade_revoke_entitlement(grant_id uuid, revoke_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_revoke_entitlement(grant_id uuid, revoke_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  affected INTEGER;
BEGIN
  IF NOT private.ocade_staff_has('grants.manage') THEN
    RAISE EXCEPTION 'Only support admins may revoke an entitlement.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Revoking an entitlement needs a recent second factor.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('revoking access');

  UPDATE public.ocade_entitlement_grants
     SET revoked_at = now(),
         revoked_by = (SELECT auth.uid()),
         revoked_reason = revoke_reason
   WHERE id = grant_id
     AND revoked_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected > 0;
END;
$function$

-- ==== public.ocade_revoke_my_computer(p_device uuid) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_revoke_my_computer(p_device uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();
begin
  if u is null then raise exception 'Authentication required' using errcode='insufficient_privilege';end if;
  update public.jarvis_devices set revoked_at=now() where id=p_device and user_id=u and revoked_at is null;

  return found;
end;
$function$

-- ==== public.ocade_revoke_other_account_sessions(p_user_id uuid, p_keep_session_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_revoke_other_account_sessions(p_user_id uuid, p_keep_session_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'auth', 'public'
AS $function$
DECLARE
  v_removed integer;
BEGIN
  DELETE FROM auth.sessions
    WHERE user_id = p_user_id
      AND (p_keep_session_id IS NULL OR id <> p_keep_session_id);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$function$

-- ==== public.ocade_revoke_unlimited(p_user uuid, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_revoke_unlimited(p_user uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reason text := private.ocade_require_reason(p_reason);
BEGIN
  PERFORM private.ocade_owner_require('end unlimited use');
  UPDATE public.ocade_unlimited_grants
     SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = v_reason
   WHERE user_id = p_user AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, 'unlimited_revoked', v_reason);
  RETURN true;
END;
$function$

-- ==== public.ocade_save_notification_preferences(p_mute_optional boolean, p_quiet_hours jsonb, p_categories jsonb) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_save_notification_preferences(p_mute_optional boolean, p_quiet_hours jsonb, p_categories jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  next_revision bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A notification preference belongs to an account.';
  END IF;

  INSERT INTO public.ocade_notification_preferences
    (user_id, mute_optional, quiet_hours, categories, updated_at, revision)
  VALUES
    (auth.uid(), p_mute_optional, p_quiet_hours, p_categories, now(), 1)
  ON CONFLICT (user_id) DO UPDATE
    SET mute_optional = EXCLUDED.mute_optional,
        quiet_hours = EXCLUDED.quiet_hours,
        categories = EXCLUDED.categories,
        updated_at = now(),
        revision = public.ocade_notification_preferences.revision + 1
  RETURNING revision INTO next_revision;

  RETURN next_revision;
END;
$function$

-- ==== public.ocade_save_provider_key(p_user_id uuid, p_key text) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_save_provider_key(p_user_id uuid, p_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare new_secret_id uuid;
begin
  if p_key is null or char_length(p_key) not between 20 and 256 or p_key !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid credential format';
  end if;
  new_secret_id := vault.create_secret(p_key, null, 'OCADE customer Gemini credential', null);
  insert into public.ocade_provider_credentials(user_id, secret_id, last_four)
    values(p_user_id, new_secret_id, right(p_key, 4))
    on conflict (user_id) do update set secret_id = excluded.secret_id,
      last_four = excluded.last_four, updated_at = now();
end;
$function$

-- ==== public.ocade_session_has_verified_factor() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_session_has_verified_factor()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM auth.mfa_factors
     WHERE user_id = auth.uid()
       AND status = 'verified'
  )
$function$

-- ==== public.ocade_session_is_live(p_user_id uuid, p_session_id uuid) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_session_is_live(p_user_id uuid, p_session_id uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'auth', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = p_session_id
      AND s.user_id = p_user_id
      AND (s.not_after IS NULL OR s.not_after > now())
  );
$function$

-- ==== public.ocade_session_meets_second_factor() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_session_meets_second_factor()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Only signed-in people are held to this; the service role and anonymous
  -- requests are governed by their own grants and policies.
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') <> 'authenticated' THEN
    RETURN true;
  END IF;
  IF auth.jwt() ->> 'aal' = 'aal2' THEN
    RETURN true;
  END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM auth.mfa_factors AS f
     WHERE f.user_id = auth.uid() AND f.status = 'verified'
  );
END;
$function$

-- ==== public.ocade_set_notification_delivery(p_id uuid, p_channel text, p_state text) [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_set_notification_delivery(p_id uuid, p_channel text, p_state text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_channel NOT IN ('in_app', 'email', 'web_push')
     OR p_state NOT IN ('sent', 'held', 'unavailable', 'failed', 'dead_letter') THEN
    RAISE EXCEPTION 'Unknown delivery channel or state' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ocade_notifications
     SET delivery = jsonb_set(COALESCE(delivery, '{}'::jsonb), ARRAY[p_channel], to_jsonb(p_state))
   WHERE id = p_id;
END;
$function$

-- ==== public.ocade_set_service_control(control_key text, pause boolean, change_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_set_service_control(control_key text, pause boolean, change_reason text)
 RETURNS ocade_service_controls
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  changed public.ocade_service_controls;
BEGIN
  IF NOT private.ocade_staff_has('execution.manage') THEN
    RAISE EXCEPTION 'Only support admins may change a service control.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Changing a service control needs a recent second factor.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('changing a service control');
  IF change_reason IS NULL OR length(btrim(change_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ocade_service_controls
     SET paused = pause, reason = btrim(change_reason),
         changed_by = (SELECT auth.uid()), changed_at = now()
   WHERE key = control_key
  RETURNING * INTO changed;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown service control.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ocade_service_control_events (key, paused, reason, changed_by)
  VALUES (control_key, pause, btrim(change_reason), (SELECT auth.uid()));
  RETURN changed;
END;
$function$

-- ==== public.ocade_set_staff_usage_limits(target_user uuid, chat_session integer, work_session integer, shared_session integer, weekly integer, offline_session integer) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_set_staff_usage_limits(target_user uuid, chat_session integer, work_session integer, shared_session integer, weekly integer, offline_session integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists(select 1 from public.ocade_staff s where s.user_id=auth.uid()
    and s.role in ('primary_owner','backup_owner')) then
    raise exception 'Owner authorization required' using errcode='insufficient_privilege';
  end if;
  insert into public.ocade_staff_usage_limits(user_id,chat_session_limit,work_session_limit,
    shared_session_limit,weekly_limit,offline_session_limit)
    values(target_user,chat_session,work_session,shared_session,weekly,offline_session)
    on conflict(user_id) do update set chat_session_limit=excluded.chat_session_limit,
      work_session_limit=excluded.work_session_limit,shared_session_limit=excluded.shared_session_limit,
      weekly_limit=excluded.weekly_limit,offline_session_limit=excluded.offline_session_limit,updated_at=now();
end;
$function$

-- ==== public.ocade_staff_adjust_usage(p_user uuid, p_surface text, p_window_kind text, p_delta_hundredths bigint, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_adjust_usage(p_user uuid, p_surface text, p_window_kind text, p_delta_hundredths bigint, p_reason text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reason text := private.ocade_require_reason(p_reason);
  v_start timestamptz;
  v_kind text;
  v_before bigint;
  v_after bigint;
BEGIN
  PERFORM private.ocade_staff_require('usage.manage', 'change a customer''s usage');
  PERFORM private.ocade_staff_may_act_on(p_user, 'usage');
  IF p_surface NOT IN ('chat', 'jarvis') OR p_window_kind NOT IN ('session', 'week') THEN
    RAISE EXCEPTION 'Choose Chat or JARVIS, and this session or this week.' USING ERRCODE = '22023';
  END IF;
  IF p_delta_hundredths IS NULL OR p_delta_hundredths = 0 OR abs(p_delta_hundredths) > 100000 THEN
    RAISE EXCEPTION 'Change usage by between one hundredth and a thousand uses.' USING ERRCODE = '22023';
  END IF;
  -- The window the customer is in now, as their own usage screen reads it.
  SELECT u.window_start INTO v_start
    FROM public.ocade_read_commercial_usage(p_user, p_surface) u WHERE u.window_kind = p_window_kind;
  v_kind := public.ocade_usage_window_kind(p_surface, p_window_kind);
  SELECT c.used_hundredths INTO v_before FROM public.ocade_commercial_usage c
   WHERE c.user_id = p_user AND c.window_kind = v_kind AND c.window_start = v_start FOR UPDATE;
  v_before := COALESCE(v_before, 0);
  v_after := GREATEST(0, v_before + p_delta_hundredths);
  INSERT INTO public.ocade_commercial_usage (user_id, window_kind, window_start, used_hundredths)
  VALUES (p_user, v_kind, v_start, v_after)
  ON CONFLICT (user_id, window_kind, window_start)
    -- Relative to what is there at write time, so a use counted meanwhile is never overwritten.
    DO UPDATE SET used_hundredths = GREATEST(0, public.ocade_commercial_usage.used_hundredths + p_delta_hundredths),
                  updated_at = now()
  RETURNING used_hundredths INTO v_after;
  INSERT INTO public.ocade_usage_adjustments
    (user_id, actor, surface, window_kind, window_start, delta_hundredths, used_before, used_after, reason)
  VALUES (p_user, auth.uid(), p_surface, p_window_kind, v_start, p_delta_hundredths, v_before, v_after, v_reason);
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, 'usage_adjusted', v_reason);
  RETURN v_after;
END;
$function$

-- ==== public.ocade_staff_begin_account_deletion(p_user uuid, p_email text, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_begin_account_deletion(p_user uuid, p_email text, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reason text := private.ocade_require_reason(p_reason);
BEGIN
  PERFORM private.ocade_staff_require('accounts.delete', 'delete an account');
  PERFORM private.ocade_staff_may_act_on(p_user, 'delete');
  IF private.ocade_staff_role_of(p_user) IS NOT NULL THEN
    RAISE EXCEPTION 'Remove their staff role before deleting the account.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user
                  AND lower(u.email) = lower(btrim(COALESCE(p_email, '')))) THEN
    RAISE EXCEPTION 'Type the account''s email address exactly to delete it.' USING ERRCODE = '22023';
  END IF;
  PERFORM private.ocade_stop_account(p_user);
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, 'account_deletion_started', v_reason);
  RETURN true;
END;
$function$

-- ==== public.ocade_staff_can(p_permission text) [function] | auth.uid(): yes | ocade_staff_can: yes ====
CREATE OR REPLACE FUNCTION public.ocade_staff_can(p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT private.ocade_staff_has(p_permission)
     AND (private.ocade_staff_role_of(auth.uid()) = 'primary_owner'
          OR COALESCE(auth.jwt() ->> 'aal', '') = 'aal2');
$function$

-- ==== public.ocade_staff_end_all_sessions(p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_end_all_sessions(p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_keep uuid := NULLIF(auth.jwt() ->> 'session_id', '')::uuid;
  v_removed integer;
BEGIN
  PERFORM private.ocade_staff_require('staff.manage', 'sign every staff member out');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  DELETE FROM auth.sessions AS s
   WHERE s.user_id IN (SELECT user_id FROM public.ocade_staff)
     AND (v_keep IS NULL OR s.id <> v_keep);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  INSERT INTO public.ocade_admin_actions (actor, action, reason)
  VALUES (auth.uid(), 'staff_sessions_ended', btrim(p_reason));
  RETURN v_removed;
END;
$function$

-- ==== public.ocade_staff_end_customer_sessions(p_user uuid, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_end_customer_sessions(p_user uuid, p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_removed integer;
BEGIN
  PERFORM private.ocade_staff_require('sessions.manage', 'end a customer''s sessions');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  IF private.ocade_staff_role_of(p_user) IN ('primary_owner', 'backup_owner') THEN
    RAISE EXCEPTION 'An owner''s sessions are ended by the owner.' USING ERRCODE = '42501';
  END IF;
  -- Another member of staff is an owner's to act on, never a colleague's.
  IF private.ocade_staff_role_of(p_user) IS NOT NULL
     AND private.ocade_staff_role_of(auth.uid()) NOT IN ('primary_owner', 'backup_owner') THEN
    RAISE EXCEPTION 'A member of staff is changed by an owner.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM auth.sessions WHERE user_id = p_user;
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, 'customer_sessions_ended', btrim(p_reason));
  RETURN v_removed;
END;
$function$

-- ==== public.ocade_staff_grant(p_email text, p_role text, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_grant(p_email text, p_role text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_email text := lower(btrim(p_email));
  v_me uuid := auth.uid();
  v_target uuid;
  v_current text;
BEGIN
  PERFORM private.ocade_staff_require('staff.manage', 'change who operates OCADE');
  IF p_role NOT IN ('backup_owner', 'admin', 'support', 'billing', 'operations', 'read_only') THEN
    RAISE EXCEPTION 'That is not a staff role.' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  -- Nobody below an owner hands out more than they hold themselves.
  IF NOT private.ocade_staff_role_of(v_me) IN ('primary_owner', 'backup_owner')
     AND EXISTS (SELECT 1 FROM unnest(private.ocade_role_permissions(p_role)) AS p(name)
                  WHERE NOT private.ocade_staff_has(p.name)) THEN
    RAISE EXCEPTION 'You can only give access you hold yourself.' USING ERRCODE = '42501';
  END IF;
  IF p_role = 'backup_owner' AND private.ocade_staff_role_of(v_me) <> 'primary_owner' THEN
    RAISE EXCEPTION 'Only the Primary Owner names a Backup Owner.' USING ERRCODE = '42501';
  END IF;

  SELECT u.id INTO v_target FROM auth.users AS u
   WHERE lower(u.email) = v_email AND u.email_confirmed_at IS NOT NULL
   LIMIT 1;

  IF v_target IS NULL THEN
    UPDATE public.ocade_staff_invites SET withdrawn_at = now()
     WHERE email = v_email AND accepted_at IS NULL AND withdrawn_at IS NULL;
    INSERT INTO public.ocade_staff_invites (email, role, invited_by, expires_at)
    VALUES (v_email, p_role, v_me, now() + interval '14 days');
    INSERT INTO public.ocade_admin_actions (actor, action, reason)
    VALUES (v_me, 'staff_invite', btrim(p_reason));
    RETURN jsonb_build_object('status', 'invited');
  END IF;

  IF v_target = v_me THEN
    RAISE EXCEPTION 'Nobody changes their own access.' USING ERRCODE = '42501';
  END IF;
  v_current := private.ocade_staff_role_of(v_target);
  IF v_current = 'primary_owner' THEN
    RAISE EXCEPTION 'The Primary Owner''s access is changed only by handing ownership over.'
      USING ERRCODE = '42501';
  END IF;
  IF v_current = 'backup_owner' AND private.ocade_staff_role_of(v_me) <> 'primary_owner' THEN
    RAISE EXCEPTION 'Only the Primary Owner changes the Backup Owner.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.ocade_staff (user_id, role, granted_by)
  VALUES (v_target, p_role, v_me)
  ON CONFLICT (user_id) DO UPDATE
    SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by, updated_at = now();
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (v_me, v_target, 'staff_grant', btrim(p_reason));
  RETURN jsonb_build_object('status', 'granted', 'user_id', v_target);
END;
$function$

-- ==== public.ocade_staff_reset_second_factor(p_user uuid, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_reset_second_factor(p_user uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.ocade_staff_require('sessions.manage', 'turn off a customer''s two-step verification');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  IF p_user = auth.uid() THEN
    RAISE EXCEPTION 'Nobody turns off their own two-step verification this way.' USING ERRCODE = '42501';
  END IF;
  IF private.ocade_staff_role_of(p_user) IN ('primary_owner', 'backup_owner') THEN
    RAISE EXCEPTION 'An owner''s two-step verification is changed by the owner.' USING ERRCODE = '42501';
  END IF;
  -- Another member of staff is an owner's to act on, never a colleague's.
  IF private.ocade_staff_role_of(p_user) IS NOT NULL
     AND private.ocade_staff_role_of(auth.uid()) NOT IN ('primary_owner', 'backup_owner') THEN
    RAISE EXCEPTION 'A member of staff is changed by an owner.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user) THEN
    RETURN false;
  END IF;
  DELETE FROM auth.sessions WHERE user_id = p_user;
  DELETE FROM public.ocade_mfa_recovery_codes WHERE user_id = p_user;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, 'second_factor_reset', btrim(p_reason));
  RETURN true;
END;
$function$

-- ==== public.ocade_staff_revoke(p_user uuid, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_revoke(p_user uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_role text;
BEGIN
  PERFORM private.ocade_staff_require('staff.manage', 'change who operates OCADE');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  v_role := private.ocade_staff_role_of(p_user);
  IF v_role IS NULL THEN
    RETURN false;
  END IF;
  IF v_role = 'primary_owner' THEN
    RAISE EXCEPTION 'The Primary Owner is removed only by handing ownership over.'
      USING ERRCODE = '42501';
  END IF;
  IF v_role = 'backup_owner' AND private.ocade_staff_role_of(v_me) <> 'primary_owner' THEN
    RAISE EXCEPTION 'Only the Primary Owner removes the Backup Owner.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.ocade_staff WHERE user_id = p_user;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (v_me, p_user, 'staff_revoke', btrim(p_reason));
  RETURN true;
END;
$function$

-- ==== public.ocade_staff_role_defaults() [function] | auth.uid(): no | ocade_staff_can: yes ====
CREATE OR REPLACE FUNCTION public.ocade_staff_role_defaults()
 RETURNS TABLE(role text, permissions text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT r.role, private.ocade_role_permissions(r.role)
    FROM unnest(ARRAY['primary_owner', 'backup_owner', 'admin', 'support', 'billing',
                      'operations', 'read_only']) AS r(role)
   WHERE public.ocade_staff_can('staff.manage');
$function$

-- ==== public.ocade_staff_set_permissions(p_user uuid, p_granted text[], p_denied text[], p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_set_permissions(p_user uuid, p_granted text[], p_denied text[], p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_role text;
BEGIN
  PERFORM private.ocade_staff_require('staff.manage', 'change who operates OCADE');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  IF p_user = v_me THEN
    RAISE EXCEPTION 'Nobody changes their own access.' USING ERRCODE = '42501';
  END IF;
  v_role := private.ocade_staff_role_of(p_user);
  IF v_role IS NULL THEN
    RETURN false;
  END IF;
  IF v_role = 'primary_owner'
     OR (v_role = 'backup_owner' AND private.ocade_staff_role_of(v_me) <> 'primary_owner') THEN
    RAISE EXCEPTION 'Only the Primary Owner changes an owner''s access.' USING ERRCODE = '42501';
  END IF;
  IF NOT private.ocade_staff_role_of(v_me) IN ('primary_owner', 'backup_owner')
     AND EXISTS (SELECT 1 FROM unnest(COALESCE(p_granted, '{}')) AS p(name)
                  WHERE NOT private.ocade_staff_has(p.name)) THEN
    RAISE EXCEPTION 'You can only give access you hold yourself.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.ocade_staff
     SET granted = COALESCE(p_granted, '{}'), denied = COALESCE(p_denied, '{}'), updated_at = now()
   WHERE user_id = p_user;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (v_me, p_user, 'staff_permissions', btrim(p_reason));
  RETURN true;
END;
$function$

-- ==== public.ocade_staff_suspend_account(p_user uuid, p_suspend boolean, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_suspend_account(p_user uuid, p_suspend boolean, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reason text := private.ocade_require_reason(p_reason);
BEGIN
  PERFORM private.ocade_staff_require('accounts.manage',
    CASE WHEN p_suspend THEN 'suspend an account' ELSE 'restore an account' END);
  PERFORM private.ocade_staff_may_act_on(p_user, 'suspend');
  IF p_suspend THEN
    PERFORM private.ocade_stop_account(p_user);
  ELSIF EXISTS (SELECT 1 FROM public.ocade_admin_actions
                 WHERE target_user = p_user AND action = 'account_deletion_started') THEN
    -- Half erased is not an account to hand back: its deletion is finished instead.
    RAISE EXCEPTION 'This account''s deletion was started. Finish deleting it.' USING ERRCODE = '42501';
  ELSE
    UPDATE auth.users SET banned_until = NULL WHERE id = p_user;
  END IF;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (auth.uid(), p_user, CASE WHEN p_suspend THEN 'account_suspended' ELSE 'account_restored' END,
          v_reason);
  RETURN true;
END;
$function$

-- ==== public.ocade_staff_transfer_ownership(p_to uuid, p_reason text, p_stay_owner boolean) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_transfer_ownership(p_to uuid, p_reason text, p_stay_owner boolean DEFAULT true)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_me uuid := auth.uid();
BEGIN
  PERFORM private.ocade_staff_require('staff.manage', 'hand over ownership');
  IF private.ocade_staff_role_of(v_me) <> 'primary_owner' THEN
    RAISE EXCEPTION 'Only the Primary Owner hands over ownership.' USING ERRCODE = '42501';
  END IF;
  -- To a verified account that is already an Owner: two deliberate steps, never one slip.
  IF private.ocade_staff_role_of(p_to) IS DISTINCT FROM 'backup_owner' THEN
    RAISE EXCEPTION 'Ownership goes to an Owner. Make them an Owner first.' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ocade_staff SET role = 'backup_owner', updated_at = now() WHERE user_id = v_me;
  UPDATE public.ocade_staff SET role = 'primary_owner', denied = '{}', updated_at = now()
   WHERE user_id = p_to;
  INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
  VALUES (v_me, p_to, 'owner_transfer', btrim(p_reason));
  IF NOT COALESCE(p_stay_owner, true) THEN
    DELETE FROM public.ocade_staff WHERE user_id = v_me;
    INSERT INTO public.ocade_admin_actions (actor, target_user, action, reason)
    VALUES (v_me, v_me, 'staff_revoke', 'Left the staff when handing over ownership.');
  END IF;
  RETURN true;
END;
$function$

-- ==== public.ocade_staff_withdraw_invite(p_invite uuid, p_reason text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_staff_withdraw_invite(p_invite uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.ocade_staff_require('staff.manage', 'change who operates OCADE');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Say why, in at least ten characters.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ocade_staff_invites SET withdrawn_at = now()
   WHERE id = p_invite AND accepted_at IS NULL AND withdrawn_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.ocade_admin_actions (actor, subject, action, reason)
  VALUES (auth.uid(), p_invite, 'staff_invite_withdrawn', btrim(p_reason));
  RETURN true;
END;
$function$

-- ==== public.ocade_two_step_set_up_in_this_sign_in() [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.ocade_two_step_set_up_in_this_sign_in()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
           SELECT 1 FROM auth.mfa_factors AS f
            WHERE f.user_id = auth.uid() AND f.status = 'verified')
     AND NOT EXISTS (
           SELECT 1
             FROM auth.sessions AS s
             JOIN auth.mfa_factors AS f ON f.user_id = s.user_id
            WHERE s.id = NULLIF(auth.jwt() ->> 'session_id', '')::uuid
              AND s.user_id = auth.uid()
              AND f.status = 'verified'
              AND f.created_at <= s.created_at)
     AND EXISTS (
           SELECT 1 FROM auth.sessions AS s
            WHERE s.id = NULLIF(auth.jwt() ->> 'session_id', '')::uuid
              AND s.user_id = auth.uid());
$function$

-- ==== public.register_browser_device_for_current_user(_browser_install_id text, _kind device_kind, _name text, _origin text, _user_agent text) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.register_browser_device_for_current_user(_browser_install_id text, _kind device_kind, _name text, _origin text, _user_agent text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$

-- ==== public.revoke_device_for_current_user(_device_id uuid) [function] | auth.uid(): yes | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.revoke_device_for_current_user(_device_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _revoked_at TIMESTAMPTZ := now();
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required';
  END IF;

  UPDATE public.devices
  SET revoked_at = COALESCE(revoked_at, _revoked_at)
  WHERE id = _device_id
    AND user_id = _uid;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.browser_grants
  SET revoked_at = COALESCE(revoked_at, _revoked_at)
  WHERE device_id = _device_id
    AND user_id = _uid;

  RETURN true;
END;
$function$

-- ==== public.rls_auto_enable() [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$

-- ==== public.tombstone_deleted_library_item() [function] | auth.uid(): no | ocade_staff_can: no ====
CREATE OR REPLACE FUNCTION public.tombstone_deleted_library_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
BEGIN
  INSERT INTO public.storage_tombstones (bucket, storage_path, owner_id, source)
  VALUES ('library', OLD.storage_path, OLD.user_id, 'ocade_library_items')
  ON CONFLICT (bucket, storage_path) DO NOTHING;
  RETURN OLD;
END;
$function$

