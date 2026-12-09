-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910010429
-- name: policy_capability_account_storage
-- ---- BEGIN STATEMENTS ----
ALTER TABLE public.ocade_organization_policies
  DROP CONSTRAINT IF EXISTS ocade_organization_policies_capabilities;

UPDATE public.ocade_organization_policies
   SET withheld_capabilities =
         array_replace(withheld_capabilities, 'privateSync', 'accountStorage')
 WHERE 'privateSync' = ANY (withheld_capabilities);

ALTER TABLE public.ocade_organization_policies
  ADD CONSTRAINT ocade_organization_policies_capabilities CHECK (
    withheld_capabilities <@ ARRAY[
      'localAI', 'accountStorage', 'browser', 'computerControl', 'codeTerminal',
      'voice', 'vision', 'automationRunner', 'monitors', 'payments',
      'desktopInstaller'
    ]::text[]
  );