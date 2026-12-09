-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909174314
-- name: ocade_tasks_and_comments
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source TEXT NOT NULL
    CHECK (source IN ('automation', 'work', 'code', 'research', 'monitor', 'system')),
  source_ref TEXT CHECK (source_ref IS NULL OR length(source_ref) <= 300),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
  request TEXT CHECK (request IS NULL OR length(request) <= 20000),
  current_step TEXT CHECK (current_step IS NULL OR length(current_step) <= 500),
  status TEXT NOT NULL CHECK (status IN (
    'CREATED', 'PLANNING', 'WAITING_PERMISSION', 'EXECUTING',
    'WAITING_USER', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'
  )),
  progress DOUBLE PRECISION CHECK (progress IS NULL OR (progress >= 0 AND progress <= 1)),
  device_id TEXT CHECK (device_id IS NULL OR length(device_id) <= 300),
  agent TEXT CHECK (agent IS NULL OR length(agent) <= 300),
  permission_requirements TEXT[] NOT NULL DEFAULT '{}',
  input_refs TEXT[] NOT NULL DEFAULT '{}',
  output_refs TEXT[] NOT NULL DEFAULT '{}',
  receipts TEXT[] NOT NULL DEFAULT '{}',
  dependency_task_ids TEXT[] NOT NULL DEFAULT '{}',
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 4000),
  scheduled_for TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ocade_tasks_user_updated_idx
  ON public.ocade_tasks (user_id, updated_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_tasks TO authenticated;
GRANT ALL ON public.ocade_tasks TO service_role;
ALTER TABLE public.ocade_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_tasks" ON public.ocade_tasks;
CREATE POLICY "own_tasks" ON public.ocade_tasks FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.ocade_task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.ocade_tasks(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES public.ocade_task_comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  resolved_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  reacted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ocade_task_comments_task_idx
  ON public.ocade_task_comments (task_id, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_task_comments TO authenticated;
GRANT ALL ON public.ocade_task_comments TO service_role;
ALTER TABLE public.ocade_task_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_task_comments" ON public.ocade_task_comments;
CREATE POLICY "own_task_comments" ON public.ocade_task_comments FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);