-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910131550
-- name: a_task_can_belong_to_a_project
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_tasks
  ADD COLUMN IF NOT EXISTS project_id UUID
  REFERENCES public.ocade_projects(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.ocade_tasks.project_id IS
  'The project this task belongs to, or NULL when it is unfiled. Set to NULL rather than cascaded when the project is deleted: deleting a project must not delete the work.';

CREATE INDEX IF NOT EXISTS ocade_tasks_project_idx
  ON public.ocade_tasks (project_id, updated_at DESC)
  WHERE project_id IS NOT NULL;