-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207164446
-- name: usage_verification_privileges
-- ---- BEGIN STATEMENTS ----
revoke all on function private.ocade_acquire_generation_permit_verification(uuid,text,text,text,text,bigint,bigint,bigint) from public,anon,authenticated;
revoke all on function private.ocade_allocate_offline_usage_verification(uuid,uuid,text,text,text,text,bigint,bigint,bigint,boolean) from public,anon,authenticated;
grant execute on function private.ocade_acquire_generation_permit_verification(uuid,text,text,text,text,bigint,bigint,bigint),private.ocade_allocate_offline_usage_verification(uuid,uuid,text,text,text,text,bigint,bigint,bigint,boolean) to service_role;