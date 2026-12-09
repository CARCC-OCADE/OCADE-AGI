-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910151102
-- name: support_case_grant_governs_the_consolidated_policy
-- ---- BEGIN STATEMENTS ----
DROP POLICY IF EXISTS "support_messages_ticket_read" ON public.ocade_support_messages;
DROP POLICY IF EXISTS "support_messages_admin_create" ON public.ocade_support_messages;
DROP POLICY IF EXISTS "support_messages_customer_create" ON public.ocade_support_messages;
DROP POLICY IF EXISTS "ocade_consolidated_select" ON public.ocade_support_messages;
DROP POLICY IF EXISTS "ocade_consolidated_insert" ON public.ocade_support_messages;

CREATE POLICY "ocade_consolidated_select" ON public.ocade_support_messages
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.ocade_support_tickets ticket
      WHERE ticket.id = ticket_id AND ticket.user_id = (SELECT auth.uid())
    )
    OR public.ocade_support_grant_active(ticket_id)
  );

CREATE POLICY "ocade_consolidated_insert" ON public.ocade_support_messages
  FOR INSERT TO authenticated WITH CHECK (
    (
      author_id = (SELECT auth.uid()) AND author_role = 'customer' AND EXISTS (
        SELECT 1 FROM public.ocade_support_tickets ticket
        WHERE ticket.id = ticket_id AND ticket.user_id = (SELECT auth.uid())
          AND ticket.status <> 'closed'
      )
    )
    OR (
      author_id = (SELECT auth.uid()) AND author_role = 'support'
      AND private.ocade_is_support_admin()
      AND public.ocade_support_grant_active(ticket_id)
    )
  );