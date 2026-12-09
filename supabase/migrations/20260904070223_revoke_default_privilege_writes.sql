-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260904070223
-- name: revoke_default_privilege_writes
-- ---- BEGIN STATEMENTS ----
REVOKE ALL ON TABLE public.ocade_organizations FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_organization_members FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_organization_invites FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_organization_groups FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_organization_group_members FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_organization_events FROM anon, authenticated;

GRANT SELECT ON TABLE public.ocade_organizations TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_members TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_invites TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_groups TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_group_members TO authenticated;
GRANT SELECT ON TABLE public.ocade_organization_events TO authenticated;

REVOKE ALL ON FUNCTION public.ocade_record_organization_event(uuid, text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON TABLE public.legal_consent_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.legal_consent_receipts TO authenticated;

REVOKE ALL ON TABLE public.ocade_payment_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ocade_invoices FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ocade_support_tickets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ocade_support_messages FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.ocade_payment_events TO authenticated;
GRANT SELECT ON TABLE public.ocade_invoices TO authenticated;
GRANT SELECT, INSERT ON TABLE public.ocade_support_tickets TO authenticated;
GRANT SELECT, INSERT ON TABLE public.ocade_support_messages TO authenticated;