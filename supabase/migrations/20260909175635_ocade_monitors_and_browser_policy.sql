-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909175635
-- name: ocade_monitors_and_browser_policy
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_monitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK (topic IN (
    'local_incident', 'weather', 'transport', 'market', 'company_news',
    'regulation', 'outage', 'security_advisory', 'project'
  )),
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 500),
  sources TEXT[] NOT NULL CHECK (array_length(sources, 1) >= 1),
  interval_ms BIGINT NOT NULL CHECK (interval_ms >= 60000),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'paused')),
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ocade_monitors_user_created_idx
  ON public.ocade_monitors (user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_monitors TO authenticated;
GRANT ALL ON public.ocade_monitors TO service_role;
ALTER TABLE public.ocade_monitors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_monitors" ON public.ocade_monitors;
CREATE POLICY "own_monitors" ON public.ocade_monitors FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.ocade_browser_site_policy (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  allow_origins TEXT[] NOT NULL DEFAULT '{}',
  deny_origins TEXT[] NOT NULL DEFAULT '{}',
  read_origins TEXT[] NOT NULL DEFAULT '{}',
  fill_origins TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_browser_site_policy TO authenticated;
GRANT ALL ON public.ocade_browser_site_policy TO service_role;
ALTER TABLE public.ocade_browser_site_policy ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_browser_site_policy" ON public.ocade_browser_site_policy;
CREATE POLICY "own_browser_site_policy" ON public.ocade_browser_site_policy FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);