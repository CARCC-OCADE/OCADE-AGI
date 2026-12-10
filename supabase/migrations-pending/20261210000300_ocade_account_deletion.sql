-- ocade-account-delete: the request step of a soft delete.
-- Additive only. The request runs as the signed-in user, so the recent second-factor gate sees auth.uid()
-- and the user's aal claim. Nothing here deletes the auth user: that happens after a 24 hour grace period
-- in a purge job that is documented but not scheduled.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz;

CREATE INDEX IF NOT EXISTS profiles_deletion_requested_idx
  ON public.profiles (deletion_requested_at) WHERE deletion_requested_at IS NOT NULL;

-- Marks the caller's profile for deletion and revokes their devices and device tokens. Idempotent: a
-- repeat request keeps the original time. Returns that time. Sessions and provider keys are ended by the
-- edge function under the service role, after this succeeds, so a retry after a failure repeats them.
CREATE OR REPLACE FUNCTION public.ocade_request_account_deletion()
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_requested timestamptz;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sign in before deleting your account.'
      USING ERRCODE = 'PT403', DETAIL = 'authentication_required';
  END IF;

  PERFORM public.ocade_require_recent_strong_auth('deleting your account');

  UPDATE public.profiles
     SET deletion_requested_at = COALESCE(deletion_requested_at, now())
   WHERE id = v_user
  RETURNING deletion_requested_at INTO v_requested;

  IF v_requested IS NULL THEN
    RAISE EXCEPTION 'There is no profile to delete.'
      USING ERRCODE = 'PT404', DETAIL = 'profile_missing';
  END IF;

  UPDATE public.jarvis_devices SET revoked_at = now() WHERE user_id = v_user AND revoked_at IS NULL;
  UPDATE public.ocade_device_tokens SET revoked_at = now() WHERE user_id = v_user AND revoked_at IS NULL;

  RETURN v_requested;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_request_account_deletion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_request_account_deletion() TO authenticated, service_role;
