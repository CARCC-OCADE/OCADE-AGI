-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260925133537
-- name: drop_orphan_enums
-- ---- BEGIN STATEMENTS ----
DROP TYPE IF EXISTS
  public.approval_decision,
  public.approval_status,
  public.approval_subject,
  public.employment_status,
  public.feature_flag_stage,
  public.launch_gate_status,
  public.msg_grant_status,
  public.msg_link_kind,
  public.msg_member_role,
  public.msg_message_kind,
  public.msg_scope_badge,
  public.msg_thread_kind,
  public.tenant_kind,
  public.tenant_role,
  public.worker_type;