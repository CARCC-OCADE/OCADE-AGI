-- Reverses 20261210000100_ocade_device_pairing.sql. Drops pairing and token data.
DROP FUNCTION IF EXISTS public.ocade_device_pair_record_failure(text, integer);
DROP TABLE IF EXISTS public.ocade_device_pair_throttle;
DROP TABLE IF EXISTS public.ocade_device_tokens;
DROP TABLE IF EXISTS public.ocade_device_pairings;
