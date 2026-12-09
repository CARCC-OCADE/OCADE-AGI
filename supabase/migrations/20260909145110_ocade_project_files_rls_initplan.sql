-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909145110
-- name: ocade_project_files_rls_initplan
-- ---- BEGIN STATEMENTS ----
DROP POLICY IF EXISTS "own_project_folders" ON public.ocade_project_folders;
CREATE POLICY "own_project_folders" ON public.ocade_project_folders FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "own_project_files" ON public.ocade_project_files;
CREATE POLICY "own_project_files" ON public.ocade_project_files FOR ALL
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);