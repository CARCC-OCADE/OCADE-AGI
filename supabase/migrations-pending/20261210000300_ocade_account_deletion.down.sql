-- Reverses 20261210000300_ocade_account_deletion.sql. Pending deletion requests are lost, and devices
-- revoked by a request stay revoked: re-pair them if a request is withdrawn.
DROP FUNCTION IF EXISTS public.ocade_request_account_deletion();
DROP INDEX IF EXISTS public.profiles_deletion_requested_idx;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS deletion_requested_at;
