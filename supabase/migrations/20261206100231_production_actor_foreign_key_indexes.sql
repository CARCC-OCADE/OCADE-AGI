-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261206100231
-- name: production_actor_foreign_key_indexes
-- ---- BEGIN STATEMENTS ----
set local lock_timeout = '3s';
set local statement_timeout = '30s';
create index if not exists ocade_service_control_events_changed_by_idx on public.ocade_service_control_events (changed_by);
create index if not exists ocade_service_controls_changed_by_idx on public.ocade_service_controls (changed_by);
create index if not exists ocade_usage_adjustments_actor_idx on public.ocade_usage_adjustments (actor);