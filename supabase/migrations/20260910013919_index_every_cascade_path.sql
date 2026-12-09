-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910013919
-- name: index_every_cascade_path
-- ---- BEGIN STATEMENTS ----
CREATE INDEX IF NOT EXISTS ocade_device_usage_leases_device_idx
  ON public.ocade_device_usage_leases (device_id);
CREATE INDEX IF NOT EXISTS ocade_offline_usage_allocations_device_idx
  ON public.ocade_offline_usage_allocations (device_id);
CREATE INDEX IF NOT EXISTS ocade_offline_usage_allocations_lease_idx
  ON public.ocade_offline_usage_allocations (lease_id);
CREATE INDEX IF NOT EXISTS ocade_offline_usage_events_device_idx
  ON public.ocade_offline_usage_events (device_id);
CREATE INDEX IF NOT EXISTS ocade_offline_usage_events_user_idx
  ON public.ocade_offline_usage_events (user_id);

CREATE INDEX IF NOT EXISTS ocade_organization_events_actor_idx
  ON public.ocade_organization_events (actor_id);
CREATE INDEX IF NOT EXISTS ocade_organization_events_subject_idx
  ON public.ocade_organization_events (subject_id);
CREATE INDEX IF NOT EXISTS ocade_organization_group_members_member_idx
  ON public.ocade_organization_group_members (member_id);
CREATE INDEX IF NOT EXISTS ocade_organization_invites_accepted_by_idx
  ON public.ocade_organization_invites (accepted_by);
CREATE INDEX IF NOT EXISTS ocade_organization_invites_invited_by_idx
  ON public.ocade_organization_invites (invited_by);
CREATE INDEX IF NOT EXISTS ocade_organization_invites_revoked_by_idx
  ON public.ocade_organization_invites (revoked_by);
CREATE INDEX IF NOT EXISTS ocade_organization_members_invited_by_idx
  ON public.ocade_organization_members (invited_by);
CREATE INDEX IF NOT EXISTS ocade_organization_policies_updated_by_idx
  ON public.ocade_organization_policies (updated_by);
CREATE INDEX IF NOT EXISTS ocade_organizations_created_by_idx
  ON public.ocade_organizations (created_by);

CREATE INDEX IF NOT EXISTS ocade_project_files_user_idx
  ON public.ocade_project_files (user_id);
CREATE INDEX IF NOT EXISTS ocade_project_folders_user_idx
  ON public.ocade_project_folders (user_id);

CREATE INDEX IF NOT EXISTS ocade_status_incident_updates_created_by_idx
  ON public.ocade_status_incident_updates (created_by);
CREATE INDEX IF NOT EXISTS ocade_status_incidents_created_by_idx
  ON public.ocade_status_incidents (created_by);
CREATE INDEX IF NOT EXISTS ocade_support_article_revisions_created_by_idx
  ON public.ocade_support_article_revisions (created_by);
CREATE INDEX IF NOT EXISTS ocade_support_articles_updated_by_idx
  ON public.ocade_support_articles (updated_by);

CREATE INDEX IF NOT EXISTS ocade_task_comments_parent_idx
  ON public.ocade_task_comments (parent_id);
CREATE INDEX IF NOT EXISTS ocade_task_comments_user_idx
  ON public.ocade_task_comments (user_id);