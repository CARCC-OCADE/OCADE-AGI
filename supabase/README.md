# Supabase production snapshot

Snapshot date: 2026-12-09. Source: Supabase project `sazhgaisyhkdbrooycdv` (OCADE, ap-southeast-2, Postgres 17).

This is a read-only copy of the live schema history and edge function source. It is not a deployment, and nothing here was applied to any database.

## Counts

- `supabase_migrations.schema_migrations`: 148 rows.
  - 142 with statements, written to `migrations/<version>_<name>.sql`.
  - 6 with NULL statements, listed in `migrations/MISSING_STATEMENTS.txt`.
- `security-review/functions.sql`: 63 SECURITY DEFINER functions in schema `public`.
  - 40 bodies contain `auth.uid()`, 3 contain `ocade_staff_can`, 22 contain neither.
- `functions/`: 4 live edge functions (20 files in total).
  - `ocade-intelligence` (7 files), `ocade-intelligence-verification` (7 files, same bundle hash as `ocade-intelligence`), `ocade-provider-keys` (3 files), `ocade-provider-keys-verification` (3 files).

## Method

- Every query was a read-only SELECT through `execute_sql`, plus `list_edge_functions` and `get_edge_function`. No DDL, no writes, no `apply_migration`.
- Migration bodies were written from the saved tool output with a script. Each body's md5 and byte length were checked against `md5(array_to_string(statements, E'\n'))` and `octet_length(...)` from the database, and all 142 matched.
- Line endings: 46 bodies are CRLF, 92 are LF-only, and 4 have a single stray CR among LF line endings. The files keep the production bytes. `.gitattributes` (`* text=auto`) normalizes text to LF on commit, so the git blobs will be LF and will not byte-match production for the CRLF and stray-CR bodies.
- Edge function files were written from the `get_edge_function` output. `ocade-intelligence` and its verification twin were written by script. `ocade-provider-keys` and its verification twin were transcribed by hand, because their tool output was inline. The API returns no per-file hash, so those two sets are not byte-verified.
- Secret scan (`sk-`, `AIza`, `sb_secret_`, `eyJ`, `password`, `vault`): 0 secret values found, 0 redactions. The hits were identifiers, comments or examples: `risk-classified` (matched by `sk-`), `vault.secrets` and `vault_config` (Supabase Vault and a table name), and a test string in an `operation-health.ts` comment.
- Customer data: no literal customer rows. The only INSERT statements with literal values are reference seeds (launch gate items, country packs and rules, role templates). The remaining INSERTs are inside function or trigger bodies.

## Review notes

- `public.ocade_read_service_controls()` is SECURITY DEFINER, its body has no `auth.uid()` or `ocade_staff_can` check, and EXECUTE is granted to `authenticated`. This snapshot did not assess whether that is intended.
- The other 21 functions with no caller check are not executable by `anon` or `authenticated`.

This snapshot is not a deployment and must not be applied as one.
