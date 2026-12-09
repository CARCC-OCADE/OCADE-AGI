-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260824111638
-- name: 20260721152140_8be97c93-e5a2-494b-bf54-f83f9ae0f6e9
-- ---- BEGIN STATEMENTS ----

-- Path convention: messenger/<thread_id>/<uuid>-<filename>
CREATE POLICY messenger_read ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'messenger'
    AND public.msg_is_thread_member(
      NULLIF(split_part(name, '/', 1), '')::uuid,
      auth.uid()
    )
  );

CREATE POLICY messenger_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'messenger'
    AND owner = auth.uid()
    AND public.msg_thread_writable(
      NULLIF(split_part(name, '/', 1), '')::uuid,
      auth.uid()
    )
  );

CREATE POLICY messenger_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'messenger'
    AND owner = auth.uid()
  );
