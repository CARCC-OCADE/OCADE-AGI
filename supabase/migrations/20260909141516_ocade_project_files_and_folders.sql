-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909141516
-- name: ocade_project_files_and_folders
-- ---- BEGIN STATEMENTS ----
CREATE TABLE public.ocade_project_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.ocade_projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND 400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ocade_project_folders_unique UNIQUE (project_id, path)
);

CREATE INDEX ocade_project_folders_project_idx
  ON public.ocade_project_folders (project_id, path);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_project_folders TO authenticated;
GRANT ALL ON public.ocade_project_folders TO service_role;
ALTER TABLE public.ocade_project_folders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own_project_folders" ON public.ocade_project_folders FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.ocade_project_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.ocade_projects(id) ON DELETE CASCADE,
  folder TEXT NOT NULL DEFAULT '' CHECK (length(folder) <= 400),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 500),
  mime TEXT NOT NULL DEFAULT 'text/plain' CHECK (length(mime) <= 200),
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  text TEXT NOT NULL,
  content_sha256 TEXT NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ocade_project_files_project_idx
  ON public.ocade_project_files (project_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ocade_project_files TO authenticated;
GRANT ALL ON public.ocade_project_files TO service_role;
ALTER TABLE public.ocade_project_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own_project_files" ON public.ocade_project_files FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);