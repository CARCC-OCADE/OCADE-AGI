-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909172951
-- name: ocade_approvals
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 4000),
  risk TEXT NOT NULL CHECK (risk IN ('read_only', 'low', 'confirm', 'high', 'prohibited')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'cancelled')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  decided_by_device UUID,
  decided_at TIMESTAMPTZ,
  CONSTRAINT ocade_approvals_window CHECK (expires_at > requested_at)
);

CREATE INDEX IF NOT EXISTS ocade_approvals_pending_idx
  ON public.ocade_approvals (user_id, status, expires_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_approvals TO authenticated;
GRANT ALL ON public.ocade_approvals TO service_role;
ALTER TABLE public.ocade_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_approvals" ON public.ocade_approvals;
CREATE POLICY "own_approvals" ON public.ocade_approvals FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.ocade_decide_approval(
  _id UUID,
  _status TEXT,
  _device_id UUID DEFAULT NULL
)
RETURNS public.ocade_approvals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  decided public.ocade_approvals;
BEGIN
  IF _status NOT IN ('approved', 'denied', 'cancelled') THEN
    RAISE EXCEPTION 'An approval can only be approved, denied or cancelled';
  END IF;

  UPDATE public.ocade_approvals
     SET status = _status,
         decided_by_device = COALESCE(_device_id, decided_by_device),
         decided_at = now()
   WHERE id = _id
     AND user_id = auth.uid()
     AND status = 'pending'
     AND expires_at > now()
  RETURNING * INTO decided;

  RETURN decided;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_decide_approval(UUID, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ocade_decide_approval(UUID, TEXT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.ocade_expire_due_approvals()
RETURNS SETOF public.ocade_approvals
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.ocade_approvals
     SET status = 'expired'
   WHERE user_id = auth.uid()
     AND status = 'pending'
     AND expires_at <= now()
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.ocade_expire_due_approvals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ocade_expire_due_approvals() TO authenticated;