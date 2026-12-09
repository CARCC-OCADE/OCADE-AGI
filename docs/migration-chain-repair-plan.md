# Migration chain repair plan

Analysis only. No file under `supabase/migrations/` was edited. Nothing was written to Supabase. The only Supabase calls were read-only: `list_migrations` and `list_tables` on project `sazhgaisyhkdbrooycdv`.

## Reproduction setup

- Server: PostgreSQL 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1), a scratch cluster on port 54329 in `/var/lib/postgresql/scratch-repro-16`. The existing `16/main` cluster was not touched.
- Order: `ls supabase/migrations/*.sql | LC_ALL=C sort`, 142 files. `MISSING_STATEMENTS.txt` is not a `.sql` file and is excluded.
- Apply: `psql -X -q -v ON_ERROR_STOP=1 -1 -f FILE` for each file, in order. The loop continues after a failure, so each file reports its own first error.
- Run A (the requested reproduction): `auth` schema stub only (`auth.users` with id/email/metadata columns; `auth.uid()`, `auth.role()`, `auth.jwt()`). Result: **137 of 142 files fail**.
- Run E (diagnostic, not the requested reproduction): adds what a hosted Supabase project provides and this repo does not: roles `anon`, `authenticated`, `service_role`, `authenticator`; schemas `extensions`, `storage`, `vault`; `auth.sessions`, `auth.mfa_factors`, extra `auth.users`/`auth.sessions` columns; `storage.buckets`, `storage.objects`, `storage.foldername()`; `vault.secrets`, `vault.decrypted_secrets`; a no-op `public.rls_auto_enable()`; database `search_path = public, extensions`. Result: **9 files fail**, 5 of them the syntax errors below.
- Parse-only check: pglast 8.9 over every file. The same 5 files fail to parse as psql reports. No unterminated quoted string. Dollar-quote openers and closers are balanced in every file (counted outside `--` comments).

## Findings

1. **Five files are not valid SQL.** Three are missing statement terminators; two contain a prose note instead of SQL. These fail regardless of what the database contains.
2. **132 further failures in run A are a missing platform baseline, not file defects.** The first file, `20260824111520_...`, needs role `authenticated` at line 43. Its transaction rolls back, so every object it would create (`public.profiles`, `public.user_roles`, `public.devices`, `public.app_role`, ...) is absent for every later file. Adding the platform roles and objects (run E) lets 133 of 142 files pass.
3. **The repo has no baseline for the tables it renames or references.** No file creates the Supabase platform roles, `auth`/`storage`/`vault` objects, or `public.rls_auto_enable()`. `public.compliance_audit_log` is created in the chain by `ALTER TABLE public.audit_log RENAME TO compliance_audit_log` in `20260824111526`, but no file creates `public.audit_log`. `public.ocade_usage_adjustments` is never created in the chain at all.
4. **One real chain gap, and two stub gaps, remain after run E.** Details in sections B and C.

## A. Syntax errors (5 files)

The psql line number for these errors does not match the failing token's line, because psql reports the position of the statement end. The token lines below come from the file text.

**1. `20260930090000_enrolled_accounts_need_their_second_factor.sql`**
- Error: `syntax error at or near "CREATE"`. Token is the `CREATE OR REPLACE FUNCTION` on line 16, right after `BEGIN` on line 14.
- Cause: the file has no statement terminators outside the function bodies. Missing `;` after `BEGIN` (line 14), after each `$$` closer, after each `REVOKE`/`GRANT` line, after the `NOTIFY pgrst, 'reload config'` line and after the final `COMMIT`.
- Proposed fix (text only): add `;` to those lines. Tested: the fixed copy parses under pglast and applies inside a transaction that is rolled back on `ocade_chain_e`. The file is recorded as applied on live, so this is a repo-only change and nothing is re-applied.

**2. `20260930091000_admin_changes_need_a_recent_second_factor.sql`**
- Error: `syntax error at or near "CREATE"`. Token is the `CREATE OR REPLACE FUNCTION` on line 10, right after `BEGIN` on line 9.
- Cause: missing `;` on lines 9 (`BEGIN`), 50, 91, 120 (each `$function$` closer), 155 (closer) and 156 (`COMMIT`).
- Proposed fix (text only): add `;` to those six lines. Tested: parses and applies (rolled back) on `ocade_chain_e`.

**3. `20260930092000_enrollment_cap_per_source.sql`**
- Error: `syntax error at or near "ALTER"`. Token is `ALTER TABLE` on line 9, right after `BEGIN` on line 8.
- Cause: the body has zero `;` characters. Missing terminators on lines 8 (`BEGIN`), 9 and 10 (the two `ALTER TABLE` statements), 12 (end of the `ADD CONSTRAINT ... CHECK` statement that starts on line 11), 14 (`CREATE INDEX`) and 17 (`COMMIT`). Line 11 is a continuation line and needs no `;`. The tested copy puts `;` on exactly lines 8, 9, 10, 12, 14 and 17.
- Proposed fix (text only): add `;` to those lines. Tested: the copy applies with a notice only (the constraint it drops does not exist yet), inside a rolled-back transaction.

**4. `20261001091000_web_push_subscriptions.sql`** and **5. `20261001093000_push_follows_the_session.sql`**
- Error: `syntax error at or near "applied"` (line 5).
- Cause: line 5 is a prose note (`applied by MCP execute_sql with its verification; text identical to supabase/migrations/<this file>`), not SQL. The note is self-referential and carries no statements. Both versions are recorded as applied on live (`list_migrations`).
- Proposed fix (text only): replace line 5 with the SQL that was actually executed on live. That SQL is not in the repo, and `list_migrations` does not return statement text. Do not reconstruct it from guesses. If the executed SQL cannot be recovered, the fallback is to diff the live schema for these two objects, which needs the user's input.

## B. Real chain gap (1 file)

**6. `20261206100231_production_actor_foreign_key_indexes.sql`**
- Error: `relation "public.ocade_usage_adjustments" does not exist` (line 9). The file only creates an index on this table.
- Cause: no file in the chain creates `public.ocade_usage_adjustments` (verified: `to_regclass` is NULL on the run-E database after the whole chain). The live project has it (`list_tables`: `public.ocade_usage_adjustments`, RLS enabled, 0 rows), so its DDL lives outside the repo.
- Proposed fix (text only): add the live definition of `public.ocade_usage_adjustments` (columns, constraints, RLS, policies) as a new file ordered before `20261206100231`. The DDL must come from a read-only dump of live, not from inference.

## C. Stub gaps and cascades (run E only)

7. **`20260902172411_account_session_authority.sql`**: `column s.ip does not exist`. Stub gap, not a file defect. Fix: extend the stub with the live `auth.sessions` columns (read-only `list_tables` on the `auth` schema).
8. **`20260930093000_one_staff_authority.sql`**: `column "email_confirmed_at" of relation "users" does not exist`. Same stub gap for `auth.users`.
9. **`20261207163859_approved_usage_policy.sql`**: `relation "public.ocade_staff" does not exist`. Cascade: `20260930093000` creates `ocade_staff` and fails before it does. Expected to resolve once item 8 is resolved.

## D. Run A baseline failures (132 files)

- Class: baseline/cascade. Each of these files either fails on a missing platform role or object, or sits after a file that does.
- Proposed fix (text only): no per-file edit. The replay needs (a) the four Supabase roles, (b) the `auth`/`storage`/`vault` objects and `public.rls_auto_enable()`, and (c) a definition for `public.audit_log` (renamed to `compliance_audit_log` by `20260824111526`) and for `public.ocade_usage_adjustments`. Whether the repo should carry a pre-chain baseline is a maintainer decision.

## Needs user confirmation against live applied history

Read-only checks run here: `list_migrations` and `list_tables`. Every item below needs the user to confirm before any repo edit.

- `20261001091000` and `20261001093000`: recorded as applied on live. The SQL behind them is not in the repo and is not returned by `list_migrations`. The user must supply it or confirm the replay approach.
- `20260930090000`, `20260930091000`, `20260930092000`: recorded as applied on live. The repo copies are not valid SQL. Confirm the executed statements before editing these copies. Adding terminators changes the repo text only; it does not re-run anything on live.
- `20261206100231` dependency: confirm the live DDL of `public.ocade_usage_adjustments` (exists on live, 0 rows) before writing a baseline file.
- Six live versions have no repo file (per `MISSING_STATEMENTS.txt`; `list_migrations` confirms all six are recorded): `20261001095000`, `20261001095200`, `20261001096000`, `20261001096100`, `20261002090000`, `20261003090000`. They cannot be replayed from the repo. Confirm whether the replay should skip them.
- Live objects that no `create table` in the chain produces: `public.ocade_unlimited_grants` and `public.ocade_push_subscriptions` (both exist on live, no match in the chain). Confirm whether these come from the two placeholder files, from the six statement-less live versions, or from outside the migration history. This is a question, not a conclusion.
- Stub fidelity for items 7-9: confirm live `auth` table columns before changing the stub.
- Whether the repo should carry a pre-chain baseline (platform roles, `public.audit_log`, `public.ocade_usage_adjustments`, `rls_auto_enable`). This is a maintainer decision.

## Full per-file results

Generated from the run logs. The psql path is replaced with `<migrations>/`; the error text is otherwise verbatim. "class" is the analysis class above.

| # | file | run A first error (literal, auth stub only) | class | run E first error (platform stubs) |
|---|---|---|---|---|
| 1 | `20260824111520_20260720120222_c726faf2-f6d1-4d0c-9e47-9673aa43118b.sql` | `psql:<migrations>/20260824111520_20260720120222_c726faf2-f6d1-4d0c-9e47-9673aa43118b.sql:43: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 2 | `20260824111523_20260720120249_bdd4f1d3-d4c4-4c34-b081-2d6c4097ba27.sql` | `psql:<migrations>/20260824111523_20260720120249_bdd4f1d3-d4c4-4c34-b081-2d6c4097ba27.sql:6: ERROR:  type "public.app_role" does not exist` | baseline/cascade | pass |
| 3 | `20260824111526_20260721133830_b2cbc094-c460-48f3-b83d-6bf036acccc9.sql` | `psql:<migrations>/20260824111526_20260721133830_b2cbc094-c460-48f3-b83d-6bf036acccc9.sql:15: ERROR:  relation "public.user_settings" does not exist` | baseline/cascade | pass |
| 4 | `20260824111528_20260721134240_2c1ea44a-fced-47ea-bcfd-35f528884460.sql` | `psql:<migrations>/20260824111528_20260721134240_2c1ea44a-fced-47ea-bcfd-35f528884460.sql:9: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 5 | `20260824111532_20260721134445_4eb84b03-6a68-40d0-9807-4579160d5272.sql` | `psql:<migrations>/20260824111532_20260721134445_4eb84b03-6a68-40d0-9807-4579160d5272.sql:8: ERROR:  relation "public.compliance_audit_log" does not exist` | baseline/cascade | pass |
| 6 | `20260824111534_20260721134651_2bb0cf70-367a-4f56-b3f1-316e2169dee8.sql` | `psql:<migrations>/20260824111534_20260721134651_2bb0cf70-367a-4f56-b3f1-316e2169dee8.sql:11: ERROR:  relation "public.user_settings" does not exist` | baseline/cascade | pass |
| 7 | `20260824111537_20260721135143_0b16767c-014b-4e5c-8b9e-12375fdee710.sql` | `psql:<migrations>/20260824111537_20260721135143_0b16767c-014b-4e5c-8b9e-12375fdee710.sql:13: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 8 | `20260824111539_20260721135426_7ca3c6c6-09f8-4e19-aef2-ef225349c77b.sql` | `psql:<migrations>/20260824111539_20260721135426_7ca3c6c6-09f8-4e19-aef2-ef225349c77b.sql:15: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 9 | `20260824111541_20260721135930_79977e44-6466-46ea-af1e-3e10bb1cc131.sql` | `psql:<migrations>/20260824111541_20260721135930_79977e44-6466-46ea-af1e-3e10bb1cc131.sql:9: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 10 | `20260824111544_20260721141946_382eee61-77fa-42d8-9b79-9c9c9b3195a3.sql` | `psql:<migrations>/20260824111544_20260721141946_382eee61-77fa-42d8-9b79-9c9c9b3195a3.sql:35: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 11 | `20260824111555_20260721142438_03071f4a-d755-4453-beea-10cd60c22e02.sql` | `psql:<migrations>/20260824111555_20260721142438_03071f4a-d755-4453-beea-10cd60c22e02.sql:18: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 12 | `20260824111557_20260721143021_71e195af-3680-4c89-be7c-b2d308c7ffcd.sql` | `psql:<migrations>/20260824111557_20260721143021_71e195af-3680-4c89-be7c-b2d308c7ffcd.sql:18: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 13 | `20260824111600_20260721143529_267f9320-a8a8-4201-b074-064407905a75.sql` | `psql:<migrations>/20260824111600_20260721143529_267f9320-a8a8-4201-b074-064407905a75.sql:15: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 14 | `20260824111602_20260721144246_5e085aff-3cc9-4e69-a5cd-340b3e874977.sql` | `psql:<migrations>/20260824111602_20260721144246_5e085aff-3cc9-4e69-a5cd-340b3e874977.sql:23: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 15 | `20260824111605_20260721144308_04ad5189-98bd-4055-987a-7d896a04cdd8.sql` | `psql:<migrations>/20260824111605_20260721144308_04ad5189-98bd-4055-987a-7d896a04cdd8.sql:6: ERROR:  function public.enforce_resume_attestation() does not exist` | baseline/cascade | pass |
| 16 | `20260824111607_20260721145409_97b93532-2d8c-4c35-a0ab-5d247f340a7a.sql` | `psql:<migrations>/20260824111607_20260721145409_97b93532-2d8c-4c35-a0ab-5d247f340a7a.sql:19: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 17 | `20260824111610_20260721145434_8280eace-1160-442d-88f7-1684c92485be.sql` | `psql:<migrations>/20260824111610_20260721145434_8280eace-1160-442d-88f7-1684c92485be.sql:5: ERROR:  function public.enforce_pack_ga_gate() does not exist` | baseline/cascade | pass |
| 18 | `20260824111612_20260721150351_1689e8de-f040-4796-bcd0-4976fea56113.sql` | `psql:<migrations>/20260824111612_20260721150351_1689e8de-f040-4796-bcd0-4976fea56113.sql:17: ERROR:  relation "public.tenants" does not exist` | baseline/cascade | pass |
| 19 | `20260824111614_20260721150416_6c740641-3749-4958-8ca7-a5393e3feaf7.sql` | `psql:<migrations>/20260824111614_20260721150416_6c740641-3749-4958-8ca7-a5393e3feaf7.sql:5: ERROR:  function public.find_conflicting_legal_id(text, text, text, text) does not exist` | baseline/cascade | pass |
| 20 | `20260824111617_20260721150450_7b63e109-84a8-4afe-94b1-e6420072c5f5.sql` | `psql:<migrations>/20260824111617_20260721150450_7b63e109-84a8-4afe-94b1-e6420072c5f5.sql:67: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 21 | `20260824111627_20260721151128_8b196716-a97b-49aa-b37b-1e8b09d89101.sql` | `psql:<migrations>/20260824111627_20260721151128_8b196716-a97b-49aa-b37b-1e8b09d89101.sql:21: ERROR:  relation "public.tenant_members" does not exist` | baseline/cascade | pass |
| 22 | `20260824111629_20260721151159_0c408ff6-94e9-427b-accf-8a37f4396eb6.sql` | `psql:<migrations>/20260824111629_20260721151159_0c408ff6-94e9-427b-accf-8a37f4396eb6.sql:10: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 23 | `20260824111633_20260721151224_c158c078-599f-4d26-8144-6221fddac054.sql` | `psql:<migrations>/20260824111633_20260721151224_c158c078-599f-4d26-8144-6221fddac054.sql:6: ERROR:  function public.is_tenant_owner_or_manager(uuid, uuid) does not exist` | baseline/cascade | pass |
| 24 | `20260824111635_20260721152101_c4b8b4e6-6d39-478f-a986-7da88cc3431f.sql` | `psql:<migrations>/20260824111635_20260721152101_c4b8b4e6-6d39-478f-a986-7da88cc3431f.sql:37: ERROR:  relation "public.tenants" does not exist` | baseline/cascade | pass |
| 25 | `20260824111638_20260721152140_8be97c93-e5a2-494b-bf54-f83f9ae0f6e9.sql` | `psql:<migrations>/20260824111638_20260721152140_8be97c93-e5a2-494b-bf54-f83f9ae0f6e9.sql:14: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 26 | `20260824111640_20260721153321_92abb662-0ac2-4900-a2b6-5724104dd1bb.sql` | pass | - | pass |
| 27 | `20260824111643_20260721160854_4e78525e-e484-4a81-b704-7df889e6d4e5.sql` | `psql:<migrations>/20260824111643_20260721160854_4e78525e-e484-4a81-b704-7df889e6d4e5.sql:9: ERROR:  relation "public.profiles" does not exist` | baseline/cascade | pass |
| 28 | `20260824111645_20260722090000_ocade_projects_outputs_memory.sql` | `psql:<migrations>/20260824111645_20260722090000_ocade_projects_outputs_memory.sql:25: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 29 | `20260824111648_20260722100000_ocade_subscriptions_usage.sql` | `psql:<migrations>/20260824111648_20260722100000_ocade_subscriptions_usage.sql:27: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 30 | `20260824111650_20260722110000_ocade_automations.sql` | `psql:<migrations>/20260824111650_20260722110000_ocade_automations.sql:37: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 31 | `20260824111702_20260724211500_ocade_automation_worker.sql` | `psql:<migrations>/20260824111702_20260724211500_ocade_automation_worker.sql:26: ERROR:  relation "public.ocade_automation_runs" does not exist` | baseline/cascade | pass |
| 32 | `20260824111706_20260730190000_ocade_controlled_rollout_gates.sql` | `psql:<migrations>/20260824111706_20260730190000_ocade_controlled_rollout_gates.sql:22: ERROR:  relation "public.launch_gate_items" does not exist` | baseline/cascade | pass |
| 33 | `20260824111709_20260803172048_07f01536-9981-4240-abe2-06d98cc07387.sql` | `psql:<migrations>/20260824111709_20260803172048_07f01536-9981-4240-abe2-06d98cc07387.sql:19: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 34 | `20260824111711_20260806120000_ocade_attachment_deletion.sql` | `psql:<migrations>/20260824111711_20260806120000_ocade_attachment_deletion.sql:104: ERROR:  relation "public.msg_attachments" does not exist` | baseline/cascade | pass |
| 35 | `20260824111714_20260815123219_b6afc017-4c53-405f-b498-96cb9cfb16f3.sql` | `psql:<migrations>/20260824111714_20260815123219_b6afc017-4c53-405f-b498-96cb9cfb16f3.sql:17: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 36 | `20260824111717_20260815123309_e4ac318c-6878-44d5-99d8-3aa45bab8f57.sql` | `psql:<migrations>/20260824111717_20260815123309_e4ac318c-6878-44d5-99d8-3aa45bab8f57.sql:27: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 37 | `20260824111719_20260815123358_a5f5c31d-c096-4e93-a7db-8a0912f4566c.sql` | `psql:<migrations>/20260824111719_20260815123358_a5f5c31d-c096-4e93-a7db-8a0912f4566c.sql:37: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 38 | `20260824111722_20260815123622_6d8f7052-38cb-4117-a197-5e7a74161b69.sql` | `psql:<migrations>/20260824111722_20260815123622_6d8f7052-38cb-4117-a197-5e7a74161b69.sql:21: ERROR:  relation "public.ocade_automation_runs" does not exist` | baseline/cascade | pass |
| 39 | `20260824111724_20260815193752_harden_security_definer_execute.sql` | `psql:<migrations>/20260824111724_20260815193752_harden_security_definer_execute.sql:12: ERROR:  function public.ocade_consume_cloud_use(uuid, timestamp with time zone, integer) does not exist` | baseline/cascade | pass |
| 40 | `20260824111727_20260815213627_ocade_billing_support_ledger.sql` | `psql:<migrations>/20260824111727_20260815213627_ocade_billing_support_ledger.sql:19: ERROR:  relation "public.user_roles" does not exist` | baseline/cascade | pass |
| 41 | `20260824111738_20260815215000_ocade_billing_support_privilege_hardening.sql` | `psql:<migrations>/20260824111738_20260815215000_ocade_billing_support_privilege_hardening.sql:17: ERROR:  relation "public.ocade_payment_events" does not exist` | baseline/cascade | pass |
| 42 | `20260824111741_20260816082730_5e025ed8-1236-4e91-a86b-01fc1d248b99.sql` | `psql:<migrations>/20260824111741_20260816082730_5e025ed8-1236-4e91-a86b-01fc1d248b99.sql:24: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 43 | `20260824111743_20260816091131_cf164c67-50c9-4dff-96ac-9035b8f7bdb8.sql` | `psql:<migrations>/20260824111743_20260816091131_cf164c67-50c9-4dff-96ac-9035b8f7bdb8.sql:7: ERROR:  relation "public.user_settings" does not exist` | baseline/cascade | pass |
| 44 | `20260824111745_20260816094050_f439d6e0-528d-45e2-a4f5-7914e07c7b2f.sql` | `psql:<migrations>/20260824111745_20260816094050_f439d6e0-528d-45e2-a4f5-7914e07c7b2f.sql:7: ERROR:  relation "public.profiles" does not exist` | baseline/cascade | pass |
| 45 | `20260824111749_20260817153000_atomic_device_revocation.sql` | `psql:<migrations>/20260824111749_20260817153000_atomic_device_revocation.sql:42: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 46 | `20260824111751_20260823090000_payment_webhook_audit.sql` | `psql:<migrations>/20260824111751_20260823090000_payment_webhook_audit.sql:50: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 47 | `20260824111753_20260823110000_atomic_payment_webhook_state.sql` | `psql:<migrations>/20260824111753_20260823110000_atomic_payment_webhook_state.sql:134: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 48 | `20260824111757_20260823111000_payment_entitlement_invoker.sql` | `psql:<migrations>/20260824111757_20260823111000_payment_entitlement_invoker.sql:27: ERROR:  relation "public.subscriptions" does not exist` | baseline/cascade | pass |
| 49 | `20260824111759_20260823140000_legal_consent_receipts.sql` | `psql:<migrations>/20260824111759_20260823140000_legal_consent_receipts.sql:49: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 50 | `20260824112355_live_supabase_security_hardening.sql` | `psql:<migrations>/20260824112355_live_supabase_security_hardening.sql:15: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 51 | `20260824112751_rls_and_foreign_key_performance.sql` | `psql:<migrations>/20260824112751_rls_and_foreign_key_performance.sql:15: ERROR:  function public.revoke_device_for_current_user(uuid) does not exist` | baseline/cascade | pass |
| 52 | `20260824112928_consolidate_permissive_rls_policies.sql` | `psql:<migrations>/20260824112928_consolidate_permissive_rls_policies.sql:135: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 53 | `20260824113408_fix_automation_enqueue_ambiguity.sql` | `psql:<migrations>/20260824113408_fix_automation_enqueue_ambiguity.sql:136: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 54 | `20260824114354_provision_messenger_storage_bucket.sql` | `psql:<migrations>/20260824114354_provision_messenger_storage_bucket.sql:15: ERROR:  relation "storage.buckets" does not exist` | baseline/cascade | pass |
| 55 | `20260827144546_restore_has_role_authenticated_execute.sql` | `psql:<migrations>/20260827144546_restore_has_role_authenticated_execute.sql:13: ERROR:  Expected RLS helper public.has_role(uuid, public.app_role) is missing` | baseline/cascade | pass |
| 56 | `20260827144549_expand_support_ticket_categories.sql` | `psql:<migrations>/20260827144549_expand_support_ticket_categories.sql:8: ERROR:  relation "public.ocade_support_tickets" does not exist` | baseline/cascade | pass |
| 57 | `20260827144553_legal_consent_and_provider_event_time.sql` | `psql:<migrations>/20260827144553_legal_consent_and_provider_event_time.sql:14: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 58 | `20260827144555_has_role_answers_only_about_the_caller.sql` | `psql:<migrations>/20260827144555_has_role_answers_only_about_the_caller.sql:21: ERROR:  type public.app_role does not exist` | baseline/cascade | pass |
| 59 | `20260827162150_record_demo_consumed_on_the_account.sql` | `psql:<migrations>/20260827162150_record_demo_consumed_on_the_account.sql:6: ERROR:  relation "public.profiles" does not exist` | baseline/cascade | pass |
| 60 | `20260827173220_the_consent_table_was_built_twice.sql` | `psql:<migrations>/20260827173220_the_consent_table_was_built_twice.sql:12: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 61 | `20260902005016_retire_demo_consumed_marker.sql` | `psql:<migrations>/20260902005016_retire_demo_consumed_marker.sql:5: ERROR:  relation "public.profiles" does not exist` | baseline/cascade | pass |
| 62 | `20260902102813_free_pro_max_catalogue.sql` | `psql:<migrations>/20260902102813_free_pro_max_catalogue.sql:6: ERROR:  relation "public.ocade_subscriptions" does not exist` | baseline/cascade | pass |
| 63 | `20260902120824_commercial_usage_windows.sql` | `psql:<migrations>/20260902120824_commercial_usage_windows.sql:5: ERROR:  relation "public.ocade_cloud_usage" does not exist` | baseline/cascade | pass |
| 64 | `20260902155725_mfa_recovery_credentials.sql` | `psql:<migrations>/20260902155725_mfa_recovery_credentials.sql:46: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 65 | `20260902172411_account_session_authority.sql` | `psql:<migrations>/20260902172411_account_session_authority.sql:46: ERROR:  relation "auth.sessions" does not exist` | baseline/cascade | `psql:<migrations>/20260902172411_account_session_authority.sql:46: ERROR:  column s.ip does not exist` |
| 66 | `20260902172744_account_session_authority_keep_default.sql` | `psql:<migrations>/20260902172744_account_session_authority_keep_default.sql:29: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 67 | `20260904023557_notification_preferences_and_history.sql` | `psql:<migrations>/20260904023557_notification_preferences_and_history.sql:28: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 68 | `20260904061307_ocade_organizations_and_membership.sql` | `psql:<migrations>/20260904061307_ocade_organizations_and_membership.sql:176: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 69 | `20260904070223_revoke_default_privilege_writes.sql` | `psql:<migrations>/20260904070223_revoke_default_privilege_writes.sql:5: ERROR:  relation "public.ocade_organizations" does not exist` | baseline/cascade | pass |
| 70 | `20260904071851_revoke_notification_write_privileges.sql` | `psql:<migrations>/20260904071851_revoke_notification_write_privileges.sql:5: ERROR:  relation "public.ocade_notifications" does not exist` | baseline/cascade | pass |
| 71 | `20260904104427_organization_ownership_before_account_deletion.sql` | `psql:<migrations>/20260904104427_organization_ownership_before_account_deletion.sql:6: ERROR:  relation "public.ocade_organizations" does not exist` | baseline/cascade | pass |
| 72 | `20260909134243_ocade_message_client_key.sql` | `psql:<migrations>/20260909134243_ocade_message_client_key.sql:5: ERROR:  relation "public.ocade_messages" does not exist` | baseline/cascade | pass |
| 73 | `20260909140619_ocade_side_conversations.sql` | `psql:<migrations>/20260909140619_ocade_side_conversations.sql:7: ERROR:  relation "public.ocade_messages" does not exist` | baseline/cascade | pass |
| 74 | `20260909141516_ocade_project_files_and_folders.sql` | `psql:<migrations>/20260909141516_ocade_project_files_and_folders.sql:12: ERROR:  relation "public.ocade_projects" does not exist` | baseline/cascade | pass |
| 75 | `20260909145110_ocade_project_files_rls_initplan.sql` | `psql:<migrations>/20260909145110_ocade_project_files_rls_initplan.sql:7: ERROR:  relation "public.ocade_project_folders" does not exist` | baseline/cascade | pass |
| 76 | `20260909163437_ocade_output_provenance.sql` | `psql:<migrations>/20260909163437_ocade_output_provenance.sql:9: ERROR:  relation "public.ocade_outputs" does not exist` | baseline/cascade | pass |
| 77 | `20260909165656_ocade_message_citations_and_reactions.sql` | `psql:<migrations>/20260909165656_ocade_message_citations_and_reactions.sql:8: ERROR:  relation "public.ocade_messages" does not exist` | baseline/cascade | pass |
| 78 | `20260909171759_devices_platform.sql` | `psql:<migrations>/20260909171759_devices_platform.sql:7: ERROR:  relation "public.devices" does not exist` | baseline/cascade | pass |
| 79 | `20260909172951_ocade_approvals.sql` | `psql:<migrations>/20260909172951_ocade_approvals.sql:22: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 80 | `20260909174314_ocade_tasks_and_comments.sql` | `psql:<migrations>/20260909174314_ocade_tasks_and_comments.sql:38: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 81 | `20260909175635_ocade_monitors_and_browser_policy.sql` | `psql:<migrations>/20260909175635_ocade_monitors_and_browser_policy.sql:23: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 82 | `20260910003634_high_risk_organization_actions_require_recent_strong_auth.sql` | `psql:<migrations>/20260910003634_high_risk_organization_actions_require_recent_strong_auth.sql:23: ERROR:  relation "auth.mfa_factors" does not exist` | baseline/cascade | pass |
| 83 | `20260910003714_organization_capability_and_tool_policies.sql` | `psql:<migrations>/20260910003714_organization_capability_and_tool_policies.sql:24: ERROR:  relation "public.ocade_organizations" does not exist` | baseline/cascade | pass |
| 84 | `20260910004324_admin_operations_read_surfaces.sql` | `psql:<migrations>/20260910004324_admin_operations_read_surfaces.sql:8: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 85 | `20260910004404_status_incidents_and_maintenance.sql` | `psql:<migrations>/20260910004404_status_incidents_and_maintenance.sql:53: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 86 | `20260910005245_support_article_publishing.sql` | `psql:<migrations>/20260910005245_support_article_publishing.sql:40: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 87 | `20260910010429_policy_capability_account_storage.sql` | `psql:<migrations>/20260910010429_policy_capability_account_storage.sql:6: ERROR:  relation "public.ocade_organization_policies" does not exist` | baseline/cascade | pass |
| 88 | `20260910010521_conversation_share_links.sql` | `psql:<migrations>/20260910010521_conversation_share_links.sql:18: ERROR:  function gen_random_bytes(integer) does not exist` | baseline/cascade | pass |
| 89 | `20260910012454_commercial_generation_permits.sql` | `psql:<migrations>/20260910012454_commercial_generation_permits.sql:6: ERROR:  function public.ocade_consume_commercial_work(uuid, text, timestamp with time zone, bigint, bigint) does not exist` | baseline/cascade | pass |
| 90 | `20260910012747_offline_usage_leases.sql` | `psql:<migrations>/20260910012747_offline_usage_leases.sql:16: ERROR:  relation "public.devices" does not exist` | baseline/cascade | pass |
| 91 | `20260910012822_claim_generation_transport.sql` | `psql:<migrations>/20260910012822_claim_generation_transport.sql:6: ERROR:  relation "public.ocade_generation_permits" does not exist` | baseline/cascade | pass |
| 92 | `20260910013421_conversation_storage_is_the_account.sql` | `psql:<migrations>/20260910013421_conversation_storage_is_the_account.sql:88: ERROR:  relation "public.ocade_conversations" does not exist` | baseline/cascade | pass |
| 93 | `20260910013746_one_read_policy_per_role.sql` | `psql:<migrations>/20260910013746_one_read_policy_per_role.sql:5: ERROR:  function public.ocade_recent_proof_window() does not exist` | baseline/cascade | pass |
| 94 | `20260910013919_index_every_cascade_path.sql` | `psql:<migrations>/20260910013919_index_every_cascade_path.sql:6: ERROR:  relation "public.ocade_device_usage_leases" does not exist` | baseline/cascade | pass |
| 95 | `20260910022314_confirm_before_granting_workspace_access.sql` | `psql:<migrations>/20260910022314_confirm_before_granting_workspace_access.sql:110: ERROR:  type "public.ocade_organization_invites" does not exist` | baseline/cascade | pass |
| 96 | `20260910074432_conversation_trash_and_restore.sql` | `psql:<migrations>/20260910074432_conversation_trash_and_restore.sql:6: ERROR:  relation "public.ocade_conversations" does not exist` | baseline/cascade | pass |
| 97 | `20260910131550_a_task_can_belong_to_a_project.sql` | `psql:<migrations>/20260910131550_a_task_can_belong_to_a_project.sql:7: ERROR:  relation "public.ocade_tasks" does not exist` | baseline/cascade | pass |
| 98 | `20260910150858_support_content_needs_a_case_grant.sql` | `psql:<migrations>/20260910150858_support_content_needs_a_case_grant.sql:16: ERROR:  relation "public.ocade_support_tickets" does not exist` | baseline/cascade | pass |
| 99 | `20260910151102_support_case_grant_governs_the_consolidated_policy.sql` | `psql:<migrations>/20260910151102_support_case_grant_governs_the_consolidated_policy.sql:18: ERROR:  role "authenticated" does not exist` | baseline/cascade | pass |
| 100 | `20260911002351_index_the_support_access_foreign_key.sql` | `psql:<migrations>/20260911002351_index_the_support_access_foreign_key.sql:6: ERROR:  relation "public.ocade_support_access_events" does not exist` | baseline/cascade | pass |
| 101 | `20260911012118_one_entitlement_authority_and_admin_grants.sql` | `psql:<migrations>/20260911012118_one_entitlement_authority_and_admin_grants.sql:40: ERROR:  relation "public.ocade_subscriptions" does not exist` | baseline/cascade | pass |
| 102 | `20260911012443_retired_subscription_history_stays_tied_to_the_account.sql` | `psql:<migrations>/20260911012443_retired_subscription_history_stays_tied_to_the_account.sql:10: ERROR:  relation "public.ocade_retired_subscriptions" does not exist` | baseline/cascade | pass |
| 103 | `20260911012515_index_the_retired_subscription_cascade_path.sql` | `psql:<migrations>/20260911012515_index_the_retired_subscription_cascade_path.sql:7: ERROR:  relation "public.ocade_retired_subscriptions" does not exist` | baseline/cascade | pass |
| 104 | `20260911015207_a_plan_change_reaches_the_subscription_row.sql` | pass | - | pass |
| 105 | `20260913042820_one_library_for_everything_a_person_keeps.sql` | `psql:<migrations>/20260913042820_one_library_for_everything_a_person_keeps.sql:16: ERROR:  relation "public.ocade_conversations" does not exist` | baseline/cascade | pass |
| 106 | `20260913044624_remove_the_database_of_the_products_ocade_is_not.sql` | `psql:<migrations>/20260913044624_remove_the_database_of_the_products_ocade_is_not.sql:147: ERROR:  relation "storage.buckets" does not exist` | baseline/cascade | pass |
| 107 | `20260913045739_two_organization_helpers_outlived_their_product.sql` | pass | - | pass |
| 108 | `20260918081533_profiles_usage_authority.sql` | `psql:<migrations>/20260918081533_profiles_usage_authority.sql:11: ERROR:  relation "public.profiles" does not exist` | baseline/cascade | pass |
| 109 | `20260918132426_offline_signing_retry.sql` | `psql:<migrations>/20260918132426_offline_signing_retry.sql:70: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 110 | `20260919002419_atomic_browser_device_registration.sql` | `psql:<migrations>/20260919002419_atomic_browser_device_registration.sql:61: ERROR:  type public.device_kind does not exist` | baseline/cascade | pass |
| 111 | `20260919104818_device_revocation_is_not_client_writable.sql` | `psql:<migrations>/20260919104818_device_revocation_is_not_client_writable.sql:22: ERROR:  relation "public.devices" does not exist` | baseline/cascade | pass |
| 112 | `20260919104828_an_operator_can_find_any_account.sql` | `psql:<migrations>/20260919104828_an_operator_can_find_any_account.sql:21: ERROR:  relation "public.profiles" does not exist` | baseline/cascade | pass |
| 113 | `20260919104842_regenerate_drops_turns_atomically.sql` | `psql:<migrations>/20260919104842_regenerate_drops_turns_atomically.sql:49: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 114 | `20260923123921_close_client_write_paths.sql` | `psql:<migrations>/20260923123921_close_client_write_paths.sql:8: ERROR:  relation "public.user_roles" does not exist` | baseline/cascade | pass |
| 115 | `20260925132538_retire_trash_payments_and_side_threads.sql` | `psql:<migrations>/20260925132538_retire_trash_payments_and_side_threads.sql:31: ERROR:  relation "public.ocade_conversations" does not exist` | baseline/cascade | pass |
| 116 | `20260925133537_drop_orphan_enums.sql` | pass | - | pass |
| 117 | `20260926063648_ocade_jarvis_web.sql` | `psql:<migrations>/20260926063648_ocade_jarvis_web.sql:8: ERROR:  relation "public.ocade_conversations" does not exist` | baseline/cascade | pass |
| 118 | `20260926111541_jarvis_device_identity.sql` | `psql:<migrations>/20260926111541_jarvis_device_identity.sql:10: ERROR:  relation "public.jarvis_devices" does not exist` | baseline/cascade | pass |
| 119 | `20260929005258_jarvis_execution_control.sql` | `psql:<migrations>/20260929005258_jarvis_execution_control.sql:30: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 120 | `20260929011930_admin_device_removal.sql` | `psql:<migrations>/20260929011930_admin_device_removal.sql:21: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 121 | `20260929061031_scoped_jarvis_controls.sql` | `psql:<migrations>/20260929061031_scoped_jarvis_controls.sql:6: ERROR:  relation "public.ocade_service_controls" does not exist` | baseline/cascade | pass |
| 122 | `20260930090000_enrolled_accounts_need_their_second_factor.sql` | `psql:<migrations>/20260930090000_enrolled_accounts_need_their_second_factor.sql:83: ERROR:  syntax error at or near "CREATE"` | syntax | `psql:<migrations>/20260930090000_enrolled_accounts_need_their_second_factor.sql:83: ERROR:  syntax error at or near "CREATE"` |
| 123 | `20260930091000_admin_changes_need_a_recent_second_factor.sql` | `psql:<migrations>/20260930091000_admin_changes_need_a_recent_second_factor.sql:156: ERROR:  syntax error at or near "CREATE"` | syntax | `psql:<migrations>/20260930091000_admin_changes_need_a_recent_second_factor.sql:156: ERROR:  syntax error at or near "CREATE"` |
| 124 | `20260930092000_enrollment_cap_per_source.sql` | `psql:<migrations>/20260930092000_enrollment_cap_per_source.sql:17: ERROR:  syntax error at or near "ALTER"` | syntax | `psql:<migrations>/20260930092000_enrollment_cap_per_source.sql:17: ERROR:  syntax error at or near "ALTER"` |
| 125 | `20260930092500_an_ended_session_stops_at_once.sql` | `psql:<migrations>/20260930092500_an_ended_session_stops_at_once.sql:28: ERROR:  schema "private" does not exist` | baseline/cascade | pass |
| 126 | `20260930093000_one_staff_authority.sql` | `psql:<migrations>/20260930093000_one_staff_authority.sql:37: ERROR:  schema "private" does not exist` | baseline/cascade | `psql:<migrations>/20260930093000_one_staff_authority.sql:647: ERROR:  column "email_confirmed_at" of relation "users" does not exist` |
| 127 | `20260930093500_a_staff_refusal_reads_correctly.sql` | `psql:<migrations>/20260930093500_a_staff_refusal_reads_correctly.sql:26: ERROR:  schema "private" does not exist` | baseline/cascade | pass |
| 128 | `20260930094000_staff_can_turn_off_a_lost_second_factor.sql` | `psql:<migrations>/20260930094000_staff_can_turn_off_a_lost_second_factor.sql:14: ERROR:  relation "public.ocade_admin_actions" does not exist` | baseline/cascade | pass |
| 129 | `20260930095000_jarvis_schedules.sql` | `psql:<migrations>/20260930095000_jarvis_schedules.sql:36: ERROR:  relation "public.ocade_conversations" does not exist` | baseline/cascade | pass |
| 130 | `20260930096000_android_devices.sql` | `psql:<migrations>/20260930096000_android_devices.sql:7: ERROR:  relation "public.jarvis_devices" does not exist` | baseline/cascade | pass |
| 131 | `20261001091000_web_push_subscriptions.sql` | `psql:<migrations>/20261001091000_web_push_subscriptions.sql:5: ERROR:  syntax error at or near "applied"` | syntax | `psql:<migrations>/20261001091000_web_push_subscriptions.sql:5: ERROR:  syntax error at or near "applied"` |
| 132 | `20261001093000_push_follows_the_session.sql` | `psql:<migrations>/20261001093000_push_follows_the_session.sql:5: ERROR:  syntax error at or near "applied"` | syntax | `psql:<migrations>/20261001093000_push_follows_the_session.sql:5: ERROR:  syntax error at or near "applied"` |
| 133 | `20261206100231_production_actor_foreign_key_indexes.sql` | `psql:<migrations>/20261206100231_production_actor_foreign_key_indexes.sql:7: ERROR:  relation "public.ocade_service_control_events" does not exist` | baseline/cascade | `psql:<migrations>/20261206100231_production_actor_foreign_key_indexes.sql:9: ERROR:  relation "public.ocade_usage_adjustments" does not exist` |
| 134 | `20261207161217_customer_provider_credentials.sql` | `psql:<migrations>/20261207161217_customer_provider_credentials.sql:12: ERROR:  schema "vault" does not exist` | baseline/cascade | pass |
| 135 | `20261207162457_provider_key_format.sql` | pass | - | pass |
| 136 | `20261207163859_approved_usage_policy.sql` | `psql:<migrations>/20261207163859_approved_usage_policy.sql:14: ERROR:  relation "public.ocade_staff" does not exist` | baseline/cascade | `psql:<migrations>/20261207163859_approved_usage_policy.sql:14: ERROR:  relation "public.ocade_staff" does not exist` |
| 137 | `20261207164104_usage_policy_verification_functions.sql` | `psql:<migrations>/20261207164104_usage_policy_verification_functions.sql:159: ERROR:  schema "private" does not exist` | baseline/cascade | pass |
| 138 | `20261207164446_usage_verification_privileges.sql` | `psql:<migrations>/20261207164446_usage_verification_privileges.sql:5: ERROR:  schema "private" does not exist` | baseline/cascade | pass |
| 139 | `20261207164452_enforce_approved_usage.sql` | `psql:<migrations>/20261207164452_enforce_approved_usage.sql:334: ERROR:  relation "public.ocade_device_usage_leases" does not exist` | baseline/cascade | pass |
| 140 | `20261207164707_percentage_usage_view.sql` | `psql:<migrations>/20261207164707_percentage_usage_view.sql:12: ERROR:  schema "private" does not exist` | baseline/cascade | pass |
| 141 | `20261207182336_owner_staff_limits_listing.sql` | `psql:<migrations>/20261207182336_owner_staff_limits_listing.sql:25: ERROR:  role "anon" does not exist` | baseline/cascade | pass |
| 142 | `20261207191706_my_computers.sql` | `psql:<migrations>/20261207191706_my_computers.sql:16: ERROR:  role "anon" does not exist` | baseline/cascade | pass |

## Method notes

- 75 migration files contain a standalone `BEGIN` line and 25 a standalone `COMMIT` line. For those files `psql -1` does not make the file atomic: the file's own `COMMIT` commits what precedes it, so a failure after that point leaves partial state. The first-error lines are unaffected, because each file's first error is still the first error in that file. The statement that a failing file rolls back applies only to files without their own `COMMIT`.
- Scratch artifacts (stub SQL, per-run logs, the table generator, the tested fixed copies) are in `/tmp/claude-0/s/436642733767/scratchpad/repro/`. That path is session-scoped and can be cleared on reboot; it is not durable.
- The scratch cluster was stopped and its data directory removed after the runs.

