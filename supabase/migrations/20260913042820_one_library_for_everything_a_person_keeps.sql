-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260913042820
-- name: one_library_for_everything_a_person_keeps
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_library_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'file')),
  source TEXT NOT NULL CHECK (source IN ('upload', 'generated')),
  name TEXT NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 300),
  mime TEXT NOT NULL CHECK (length(mime) <= 200),
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  storage_path TEXT NOT NULL UNIQUE CHECK (btrim(storage_path) <> ''),
  conversation_id UUID REFERENCES public.ocade_conversations (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.ocade_library_items IS
  'Library index: uploaded and generated files and images. One row per object in the private library bucket. Never stores the bytes, a prompt or a response.';

CREATE INDEX IF NOT EXISTS ocade_library_items_owner_idx
  ON public.ocade_library_items (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ocade_library_items_conversation_idx
  ON public.ocade_library_items (conversation_id)
  WHERE conversation_id IS NOT NULL;

ALTER TABLE public.ocade_library_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_library_items FORCE ROW LEVEL SECURITY;

CREATE POLICY ocade_library_items_select_own
  ON public.ocade_library_items FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY ocade_library_items_insert_own
  ON public.ocade_library_items FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY ocade_library_items_update_own
  ON public.ocade_library_items FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY ocade_library_items_delete_own
  ON public.ocade_library_items FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.tombstone_deleted_library_item()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  INSERT INTO public.storage_tombstones (bucket, storage_path, owner_id, source)
  VALUES ('library', OLD.storage_path, OLD.user_id, 'ocade_library_items')
  ON CONFLICT (bucket, storage_path) DO NOTHING;
  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION public.tombstone_deleted_library_item() IS
  'Records a library object for purging. SECURITY DEFINER because it must also run during the cascade from an account deletion, where the caller cannot write the tombstone table.';

REVOKE ALL ON FUNCTION public.tombstone_deleted_library_item() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ocade_library_items_tombstone_storage ON public.ocade_library_items;
CREATE TRIGGER ocade_library_items_tombstone_storage
  AFTER DELETE ON public.ocade_library_items
  FOR EACH ROW EXECUTE FUNCTION public.tombstone_deleted_library_item();

CREATE OR REPLACE FUNCTION public.ocade_delete_all_library_items()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_removed integer;
BEGIN
  WITH deleted AS (
    DELETE FROM public.ocade_library_items
    WHERE user_id = auth.uid()
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_removed FROM deleted;
  RETURN v_removed;
END;
$$;

COMMENT ON FUNCTION public.ocade_delete_all_library_items() IS
  'Removes every library item belonging to the caller and tombstones their objects. SECURITY INVOKER: bounded by the caller own RLS.';

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('library', 'library', false, 104857600)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS ocade_library_objects_select_own ON storage.objects;
CREATE POLICY ocade_library_objects_select_own
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS ocade_library_objects_insert_own ON storage.objects;
CREATE POLICY ocade_library_objects_insert_own
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS ocade_library_objects_delete_own ON storage.objects;
CREATE POLICY ocade_library_objects_delete_own
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP TABLE IF EXISTS public.ocade_outputs CASCADE;