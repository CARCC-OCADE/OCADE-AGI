-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260911012118
-- name: one_entitlement_authority_and_admin_grants
-- ---- BEGIN STATEMENTS ----
-- One authority for commercial access, and grants that are not fake payments.
--
-- `PLAN.md` Phase 19: "Merge historical subscription/payment authorities into
-- one server-authoritative billing-event/subscription/entitlement system while
-- preserving history ... Admin grants are separate entitlements, never fake
-- payments."
--
-- Nothing wrote the table the entitlement resolver read. A customer could
-- complete a real payment, have it verified, recorded and audited — and still
-- be on Free, because the row landed in the other table.

-- ------------------------------------------------- the retired authority --

CREATE TABLE IF NOT EXISTS public.ocade_retired_subscriptions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  plan_id TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL,
  catalogue_version TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  retired_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.ocade_retired_subscriptions IS
  'History from the retired ocade_subscriptions table. Read-only evidence: it grants no entitlement and nothing reads it to decide access.';

INSERT INTO public.ocade_retired_subscriptions (
  id, user_id, plan_id, started_at, expires_at, status, catalogue_version, created_at, updated_at
)
SELECT id, user_id, plan_id, started_at, expires_at, status,
       catalogue_version, created_at, updated_at
  FROM public.ocade_subscriptions
ON CONFLICT (id) DO NOTHING;

DROP TABLE IF EXISTS public.ocade_subscriptions;

ALTER TABLE public.ocade_retired_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ocade_retired_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ocade_retired_subscriptions TO service_role;

/* A person may read their own history. Nobody may write it. */
DROP POLICY IF EXISTS "retired_subscription_own_read" ON public.ocade_retired_subscriptions;
CREATE POLICY "retired_subscription_own_read" ON public.ocade_retired_subscriptions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
GRANT SELECT ON public.ocade_retired_subscriptions TO authenticated;

-- -------------------------------------------------------- admin grants --

CREATE TABLE IF NOT EXISTS public.ocade_entitlement_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  tier TEXT NOT NULL CHECK (tier IN ('pro', 'max')),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 10),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ocade_entitlement_grants_window_check CHECK (ends_at > starts_at),
  CONSTRAINT ocade_entitlement_grants_max_window_check
    CHECK (ends_at <= starts_at + INTERVAL '366 days')
);

COMMENT ON TABLE public.ocade_entitlement_grants IS
  'Entitlement OCADE decided to give: who gave it, to whom, why, for how long, and whether it was revoked. Never a payment record.';

CREATE INDEX IF NOT EXISTS ocade_entitlement_grants_user_idx
  ON public.ocade_entitlement_grants (user_id, ends_at DESC);
CREATE INDEX IF NOT EXISTS ocade_entitlement_grants_granted_by_idx
  ON public.ocade_entitlement_grants (granted_by, created_at DESC);

ALTER TABLE public.ocade_entitlement_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ocade_entitlement_grants FROM PUBLIC, anon;
GRANT SELECT ON public.ocade_entitlement_grants TO authenticated;
GRANT ALL ON public.ocade_entitlement_grants TO service_role;

DROP POLICY IF EXISTS "entitlement_grants_own_read" ON public.ocade_entitlement_grants;
CREATE POLICY "entitlement_grants_own_read" ON public.ocade_entitlement_grants
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP FUNCTION IF EXISTS public.ocade_active_entitlement_grant(UUID);
CREATE OR REPLACE FUNCTION public.ocade_active_entitlement_grant(target_user UUID)
RETURNS TABLE (tier TEXT, starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, reason TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT g.tier, g.starts_at, g.ends_at, g.reason
    FROM public.ocade_entitlement_grants g
   WHERE g.user_id = target_user
     AND g.revoked_at IS NULL
     AND g.starts_at <= now()
     AND g.ends_at > now()
   ORDER BY CASE g.tier WHEN 'max' THEN 2 ELSE 1 END DESC, g.ends_at DESC
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.ocade_active_entitlement_grant(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_active_entitlement_grant(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.ocade_grant_entitlement(
  target_user UUID,
  grant_tier TEXT,
  grant_reason TEXT,
  days INTEGER DEFAULT 30
)
RETURNS public.ocade_entitlement_grants
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  created public.ocade_entitlement_grants;
BEGIN
  IF NOT private.ocade_is_support_admin() THEN
    RAISE EXCEPTION 'Only support admins may grant an entitlement.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Granting an entitlement needs a recent second factor.' USING ERRCODE = '42501';
  END IF;

  IF days IS NULL OR days < 1 OR days > 366 THEN
    RAISE EXCEPTION 'A grant runs for between 1 and 366 days.' USING ERRCODE = '22023';
  END IF;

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
$$;
REVOKE ALL ON FUNCTION public.ocade_grant_entitlement(UUID, TEXT, TEXT, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_grant_entitlement(UUID, TEXT, TEXT, INTEGER)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ocade_revoke_entitlement(
  grant_id UUID,
  revoke_reason TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  affected INTEGER;
BEGIN
  IF NOT private.ocade_is_support_admin() THEN
    RAISE EXCEPTION 'Only support admins may revoke an entitlement.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(current_setting('request.jwt.claim.aal', true),
              (current_setting('request.jwt.claims', true)::json ->> 'aal')) IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Revoking an entitlement needs a recent second factor.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.ocade_entitlement_grants
     SET revoked_at = now(),
         revoked_by = (SELECT auth.uid()),
         revoked_reason = revoke_reason
   WHERE id = grant_id
     AND revoked_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_revoke_entitlement(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_revoke_entitlement(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ocade_my_entitlement_grant()
RETURNS TABLE (tier TEXT, starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, reason TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT g.tier, g.starts_at, g.ends_at, g.reason
    FROM public.ocade_active_entitlement_grant((SELECT auth.uid())) g;
$$;
REVOKE ALL ON FUNCTION public.ocade_my_entitlement_grant() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_my_entitlement_grant() TO authenticated, service_role;

-- ------------------------------------------ what a billing operator sees --

DROP POLICY IF EXISTS subscriptions_admin_read ON public.subscriptions;
CREATE POLICY subscriptions_admin_read ON public.subscriptions
  FOR SELECT TO authenticated USING (private.ocade_is_support_admin());

DROP POLICY IF EXISTS payment_events_admin_read ON public.ocade_payment_events;
CREATE POLICY payment_events_admin_read ON public.ocade_payment_events
  FOR SELECT TO authenticated USING (private.ocade_is_support_admin());

DROP POLICY IF EXISTS invoices_admin_read ON public.ocade_invoices;
CREATE POLICY invoices_admin_read ON public.ocade_invoices
  FOR SELECT TO authenticated USING (private.ocade_is_support_admin());

DROP POLICY IF EXISTS retired_subscription_admin_read ON public.ocade_retired_subscriptions;
CREATE POLICY retired_subscription_admin_read ON public.ocade_retired_subscriptions
  FOR SELECT TO authenticated USING (private.ocade_is_support_admin());

DROP POLICY IF EXISTS entitlement_grants_admin_read ON public.ocade_entitlement_grants;
CREATE POLICY entitlement_grants_admin_read ON public.ocade_entitlement_grants
  FOR SELECT TO authenticated USING (private.ocade_is_support_admin());

CREATE OR REPLACE FUNCTION public.ocade_admin_seat_overview()
RETURNS TABLE (
  organization_id UUID,
  organization_name TEXT,
  created_at TIMESTAMPTZ,
  seats BIGINT,
  admins BIGINT,
  pending_invites BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NOT private.ocade_is_support_admin() THEN
    RAISE EXCEPTION 'Only a support admin may read the seat overview.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT o.id,
         o.name,
         o.created_at,
         count(m.user_id) FILTER (WHERE m.state = 'active') AS seats,
         count(m.user_id) FILTER (WHERE m.state = 'active' AND m.role IN ('owner', 'admin'))
           AS admins,
         (SELECT count(*) FROM public.ocade_organization_invites i
           WHERE i.organization_id = o.id
             AND i.accepted_at IS NULL
             AND i.revoked_at IS NULL
             AND i.expires_at > now()) AS pending_invites
    FROM public.ocade_organizations o
    LEFT JOIN public.ocade_organization_members m ON m.organization_id = o.id
   GROUP BY o.id, o.name, o.created_at
   ORDER BY count(m.user_id) FILTER (WHERE m.state = 'active') DESC, o.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.ocade_admin_seat_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ocade_admin_seat_overview() TO authenticated, service_role;