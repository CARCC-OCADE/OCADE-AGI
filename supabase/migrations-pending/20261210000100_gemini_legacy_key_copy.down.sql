-- Reverses 20261210000100_gemini_legacy_key_copy.sql. Pending draft; not applied anywhere.
-- Run before 20261210000000_model_registry.down.sql, which needs the copied rows gone first.
--
-- Deletes only the rows the copy made: a Gemini customer row whose key value equals that user's
-- legacy key. A key the user saved in the registry since then has a different value and stays.
-- The cleanup trigger removes each deleted row's Vault secret. The legacy table and its Vault
-- secrets are not touched.

delete from public.ai_provider_keys as k
 using public.ai_providers as p,
       public.ocade_provider_credentials as c,
       vault.decrypted_secrets as legacy,
       vault.decrypted_secrets as copied
 where k.owner = 'customer'
   and p.id = k.provider_id
   and p.wire_format = 'google_gemini'
   and p.key_secret_name = 'GEMINI_API_KEY'
   and c.user_id = k.user_id
   and legacy.id = c.secret_id
   and copied.id = k.vault_secret_id
   and copied.decrypted_secret = legacy.decrypted_secret;
