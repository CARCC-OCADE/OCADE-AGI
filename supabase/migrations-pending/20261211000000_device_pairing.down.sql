-- Reverses 20261211000000_device_pairing.sql. Pending draft; not applied anywhere.
-- Paired devices stay as jarvis_devices rows, but their tokens stop working with the table drop.

DROP FUNCTION IF EXISTS public.ocade_redeem_device_pairing(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.ocade_bind_device_pairing(text, text);
DROP FUNCTION IF EXISTS public.ocade_pairing_record_failure(text);
DROP FUNCTION IF EXISTS public.ocade_pairing_source_blocked(text);
DROP FUNCTION IF EXISTS public.ocade_issue_device_pairing_code();
DROP TABLE IF EXISTS public.jarvis_pairing_attempts;
DROP TABLE IF EXISTS public.jarvis_device_tokens;
DROP TABLE IF EXISTS public.jarvis_pairing_codes;
