-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260909163437
-- name: ocade_output_provenance
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_outputs
  ADD COLUMN IF NOT EXISTS produced_by TEXT CHECK (length(produced_by) BETWEEN 1 AND 300),
  ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS evidence TEXT CHECK (length(evidence) <= 2000),
  ADD COLUMN IF NOT EXISTS context JSONB;

COMMENT ON COLUMN public.ocade_outputs.produced_by IS
  'The surface or pack that produced this output, e.g. "ocade.data:data.summarise". Null only on rows written before provenance was recorded.';
COMMENT ON COLUMN public.ocade_outputs.verified IS
  'Whether the producing step confirmed its own result. A permanent property of the output, rendered every time it is listed.';
COMMENT ON COLUMN public.ocade_outputs.evidence IS
  'The producer''s own evidence line, stored verbatim.';
COMMENT ON COLUMN public.ocade_outputs.context IS
  'Snapshot of the conversation, message, project and files this output was made from. Read whole; never filtered on.';

CREATE INDEX IF NOT EXISTS ocade_outputs_user_verified_idx
  ON public.ocade_outputs (user_id, verified, created_at DESC);