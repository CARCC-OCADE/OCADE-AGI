# Production gates runbook

Owner runbook for taking a release from the repo to production: Supabase schema, edge functions, the Worker
and ocade.in, cutover, and the installer. Run the gates in order. Stop at the first failed gate.

Nothing in this file is run by CI. Every command is typed by the owner, in a shell that holds the secrets
for that step. Secrets come from the environment only and never go into a file, a commit or a chat.

Snapshot: 2026-12-09. Source facts are in `supabase/README.md`, `supabase/security-review/` and the workflow
files named below.

## Status at snapshot

| Gate | Step | Status | Why |
|---|---|---|---|
| 1 | Backup | Ready, with an owner step | Schema dump is scripted. Rows are not in it (see gate 1). |
| 2 | Live policy and grant comparison | Ready | Read-only queries below. Baseline is the 2026-12-09 audit. |
| 3 | Apply pending migrations | BLOCKED | `migration_dry_run.py` exits 1 with 10 findings, all in rollback files. The migrations are drafts "not applied anywhere". |
| 4 | Edge functions | BLOCKED | `ocade-account-delete` has a README only. Deploy runs after gate 3. |
| 5 | Worker deploy | BLOCKED | No Worker config or Worker deploy job in the repo. `deploy-site.yml` deploys Vercel and GitHub Pages. |
| 6 | ocade.in parity | BLOCKED | No parity script or route list in the repo. The auth redirect allow-list is dashboard config and is unverified. |
| 7 | Cutover | BLOCKED | No cutover procedure in the repo. |
| 8 | Installer publish | Ready in principle | `stable-release.yml` takes an `rc.N-vX.Y.Z` tag. Needs the owner's signing and R2 secrets. |

Release precondition: build from a reviewed commit, not a checkpoint. The current branch head is
`wip(rebrand): checkpoint of in-progress identifier rename`. Confirm CI is green for the release commit before
gate 1:

```
gh run list --commit <release-sha> --limit 20 --json name,conclusion,headSha
```

Pass: every required workflow for that SHA reports `conclusion: success`.

Set these once per shell, outside the repo:

```
export RELEASE_DATE=$(date -u +%Y%m%dT%H%M%SZ)
export BACKUP_DIR=/secure/path/gate-backups/$RELEASE_DATE
```

---

## Gate 1. Backup

The schema is dumped by `scripts/supabase/backup_schema.py`. It writes `supabase-schema-<stamp>.sql` with
`pg_dump --schema-only --no-owner --no-privileges`. The upload is create-only to R2 bucket
`ocade-private-models` under `supabase-schema/`.

**Dry run first.** It opens no connection and writes no file, but it exits 0 even when a variable is missing,
so read the lines it prints:

```
scripts/supabase/backup_schema.py --dry-run --upload --out-dir "$BACKUP_DIR"
```

Pass: the output contains `SUPABASE_DB_URL: set, parses as a postgres URI`, and each of `R2_ENDPOINT_URL`,
`R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` reads `set`. Any `NOT SET` line is a fail.

**Real run.** Use a PostgreSQL 17 `pg_dump` (production is 17; an older `pg_dump` is refused by the server):

```
SUPABASE_DB_URL='postgresql://<read-only-role>:<password>@<host>:5432/postgres?sslmode=require' \
R2_ENDPOINT_URL=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \
scripts/supabase/backup_schema.py --pg-dump /path/to/pg17/pg_dump --out-dir "$BACKUP_DIR" --upload
```

Pass: stdout shows `wrote $BACKUP_DIR/supabase-schema-<stamp>.sql` and then
`uploaded ocade-private-models/supabase-schema/supabase-schema-<stamp>.sql (<n> bytes)`, and the exit code is 0.
The local file is non-empty and contains `CREATE TABLE`.

**Owner step, not in the script.** A schema-only dump has no rows. The rollback files in gate 3 drop tables and
columns, so they destroy data the dump does not hold. Before gate 3, the owner must confirm a data restore
point (Supabase point-in-time recovery or a project backup) and record its timestamp in the release log.
Without it, gate 3 does not start.

Rollback: none needed. The backup adds files and removes nothing. If the upload fails, the local copy stays.
Restore a dump only into a scratch database, never straight into production.

---

## Gate 2. Live policy and grant comparison (read-only)

Compare the live state with the repo. The repo's expected state is the 142 migrations in `supabase/migrations/`
(the production snapshot) plus the pending files. The audit baseline is
`supabase/security-review/live-audit-2026-12-09.md`, sections 3 and 4. `supabase/security-review/proposed-revokes.sql`
is a proposal and is not applied. Gate 2 must not apply it.

Use a read-only role, and force the session read-only as well. Write the three queries to a scratch file
outside the repo, or pipe them in:

```
psql "$SUPABASE_DB_URL" -X -A -F $'\t' -v ON_ERROR_STOP=1 \
  -c 'set default_transaction_read_only = on' -f - > "$BACKUP_DIR/live-$RELEASE_DATE.tsv" <<'SQL'
-- 2a. Row-level security policies in public
select 'policy' as kind, tablename, policyname, cmd, roles::text, qual, with_check
  from pg_policies where schemaname = 'public'
 order by tablename, policyname;

-- 2b. Table and view grants, PUBLIC included
select 'table_grant' as kind, c.relname, coalesce(r.rolname, 'PUBLIC') as grantee, a.privilege_type
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  left join pg_roles r on r.oid = a.grantee
 where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
 order by 2, 3, 4;

-- 2c. Function grants and SECURITY DEFINER flag in public
select 'function_grant' as kind, p.proname, p.prosecdef, coalesce(r.rolname, 'PUBLIC') as grantee, a.privilege_type
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  left join pg_roles r on r.oid = a.grantee
 where n.nspname = 'public'
 order by 2, 4, 5;
SQL
```

Pass: every policy and grant in the output is produced by a migration in `supabase/migrations/` (or by a file
the owner has approved in `migrations-pending/`). The 2026-12-09 audit findings still hold:

- Section 4: `public.ocade_delete_all_library_items()` is executable by `anon`, `authenticated` and `PUBLIC`.
  `public.ocade_enforce_second_factor()` is executable by `anon` and `authenticated`. No other non-DEFINER
  public function is executable by `anon` or `PUBLIC`.
- Section 5: no SECURITY DEFINER function in `public` is executable by `anon` or `PUBLIC`.
- `public.ocade_read_service_controls()` is SECURITY DEFINER with EXECUTE for `authenticated`. Its body has no
  caller check. `supabase/README.md` notes that this was not assessed for intent.

Any row that differs from these is drift. Stop and resolve it before gate 3.

Rollback: none. These are read-only queries. If a session was left read-write by mistake, end it and rerun the
queries. Confirm nothing changed with the audit diff.

---

## Gate 3. Apply pending migrations

Pending files are in `supabase/migrations-pending/`, in filename order. They are drafts and have never been
applied. Each `<stamp>_<name>.sql` has a `<stamp>_<name>.down.sql` for rollback.

**3a. Pre-checks.**

```
scripts/supabase/migration_dry_run.py
```

Pass: exit 0 with `0 finding(s)`. This check is offline. It verifies the pairing, names, uniqueness and the
backup-note rule for destructive statements.

Current result: exit 1, 10 findings, all in rollback files, for example
`20261210000000_model_registry.down.sql: line 5 drops a table without a preceding backup note`.

To clear a finding, a reviewer adds a line `-- backup: <reference>` near the top of that rollback file. The
reference must name a real backup, such as the gate 1 key `supabase-schema/supabase-schema-<stamp>.sql` or the
restore point. Adding the note asserts that the backup exists, so the owner confirms it. Editing a pending
migration is a separate reviewed change. The runbook does not make it.

Also read the columns of the migration history table before any insert:

```
psql "$SUPABASE_DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "set default_transaction_read_only = on" -c \
  "select column_name, data_type from information_schema.columns where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' order by ordinal_position"
```

**3b. Rehearsal.** Restore the gate 1 dump into a scratch Postgres 17 database that has the Supabase auth schema
and roles (an owner-created Supabase branch, or a local stack). Then:

1. Dump the schema: `pg_dump --schema-only --no-owner --no-privileges -d scratch > pre.sql`.
2. Apply the up files in order (3c). Apply the down files in reverse (rollback below).
3. Dump again to `post.sql`. Pass: `diff pre.sql post.sql` is empty.

A rehearsal that fails means no production apply.

**3c. Apply, production.** Run only after gates 1 and 2 pass, the checker exits 0 and the rehearsal passed.

```
for f in $(find supabase/migrations-pending -maxdepth 1 -name '*.sql' ! -name '*.down.sql' | sort); do
  echo "applying $f"
  psql "$SUPABASE_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f "$f" || break
done
```

Record each applied version in `supabase_migrations.schema_migrations`, using the column list from 3a, so the
history matches production. Do not guess the insert.

Pass: every `psql` exits 0. The three new tables (`ai_providers`, `ai_models`, `ai_provider_keys`) have
`relrowsecurity = true`:

```
psql "$SUPABASE_DB_URL" -X -c "set default_transaction_read_only = on" -c \
  "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('ai_providers','ai_models','ai_provider_keys')"
```

Then rerun gate 2 and diff against the gate 2 output. Only the new objects may differ.

**Rollback.** Run the down files in reverse filename order, each in one transaction:

```
for f in $(find supabase/migrations-pending -maxdepth 1 -name '*.down.sql' | sort -r); do
  echo "reverting $f"
  psql "$SUPABASE_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f "$f" || break
done
```

Warning: the down files drop tables and columns. Rows written after the apply are lost, and so are rows in
dropped tables. Restoring rows is a separate owner decision that uses the gate 1 restore point. Remove the
recorded version rows afterwards. Do not run a down file after cutover (gate 7) without an owner decision.

---

## Gate 4. Edge functions

Functions are in `supabase/functions/` (the four live functions) and `supabase/functions-pending/`. Live
functions are not redeployed unless the owner asks. The `*-verification` copies of the live functions are not
deployed.

Deploy only after gate 3, because the device functions call database functions created there.

| Function | Source | Deployable now |
|---|---|---|
| `ocade-device-pair` | `supabase/functions-pending/ocade-device-pair/index.ts` | Yes, after gate 3. Contract: `supabase/contracts/ocade-device-pair.md` |
| `ocade-device-tasks` | `supabase/functions-pending/ocade-device-tasks/index.ts` | Yes, after gate 3. Contract: `supabase/contracts/ocade-device-tasks.md` |
| `ocade-companion-model` | `supabase/functions-pending/ocade-companion-model/index.ts` | Yes, after gate 3 |
| `ocade-account-delete` | README only, no `index.ts` | No. Blocked until code exists |
| `_shared` | `supabase/functions-pending/_shared/` | Not a function. Imported by the functions above |

Pre-deploy: run the tests that ship with the functions (`handler.test.ts` in the device functions and
`_shared/adapters.test.ts`). They use Deno and `jsr:@std/assert`. Deno was not run in this session.

Deploy, once per function:

```
supabase functions deploy <name> --project-ref <project-ref>
```

Unverified: this command was not checked against current Supabase CLI docs. Context7 returned a quota error
in this session. Confirm the flags with `supabase functions deploy --help` before use. Set the function secrets
with the owner's secret process. Never put a secret in the repo or the command line.

Pass: the function list shows the new version as active for each function. An unauthenticated request returns
an auth error (401 or 403) or a 200 for public routes. It must not return 404 or 5xx:

```
curl -sS -o /dev/null -w '%{http_code}\n' "https://<project-ref>.supabase.co/functions/v1/<name>"
```

Rollback: redeploy the previous source revision of the same function with the same command. Roll functions back
before the database. Rolling the database back first leaves functions calling missing objects.

---

## Gate 5. Worker deploy (BLOCKED)

The repo has no Cloudflare Worker config (`wrangler.toml` or similar) and no workflow that deploys one. The
closest workflow is `.github/workflows/deploy-site.yml`. It triggers a Vercel deploy hook on release or manual
dispatch (`deploy-vercel`) and publishes the docs to GitHub Pages (`deploy-docs`). It does not deploy a Worker.
The `workers.dev` text found in the repo is in an icon map and in an optional skill, not a deploy.

The owner must supply: the Worker name, the config file path, and the workflow file that deploys it. Then this
gate can be written.

Read-only check of the existing deploy workflow for the release commit:

```
gh run list --workflow deploy-site.yml --limit 5 --json databaseId,headSha,conclusion,event,createdAt
```

Pass (for the site deploy): the most recent run for the release SHA has `conclusion: success`.

Rollback: dispatch the same deploy workflow from a branch or tag that points at the last known-good commit. The
dispatch needs a ref name, so a bare SHA does not work.

---

## Gate 6. ocade.in parity checks (BLOCKED for the route list)

There is no parity script in the repo. The checks below are read-only and show the shape. The owner supplies the
route list, and the list is compared with the expected status codes.

For each route `R` in the owner's list, run against the old origin and the new origin:

```
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' "https://ocade.in<R>"
```

Pass: every route returns the status code and content type on the owner's list. For static routes, the body
hash matches between old and new:

```
diff <(curl -sS "https://<old-origin><R>" | sha256sum) <(curl -sS "https://ocade.in<R>" | sha256sum)
```

Auth redirect allow-list: `docs/security/auth-verification.md` (row 14) marks it UNVERIFIED. The allow-list is in
the Supabase Auth dashboard. The owner confirms that the redirect URLs include `https://ocade.in` and any new
origin, using the dashboard, before cutover.

Rollback: point traffic back to the previous origin, or redeploy the previous revision (gate 5).

---

## Gate 7. Cutover (BLOCKED)

The repo has no cutover procedure, so the mechanism is owner-defined. The gate passes when all of these hold:

- Gates 1 to 6 have passed, with the evidence recorded in the release log.
- The owner has signed off in writing, with a timestamp.
- Gate 6 checks run again five minutes after the switch and pass.

Rollback: revert the traffic switch to the previous origin. This is the only rollback after cutover. Once
writes reach the new database, running a down file (gate 3) would destroy them, so a database rollback needs a
separate owner decision.

---

## Gate 8. Installer publish

The installer ships from `.github/workflows/stable-release.yml`. Its dispatch input is `tag`, an exact annotated
claim tag `rc.N-vX.Y.Z` (or a canary tag `canary.<stamp>-vX.Y.Z`). The optional `baseline-manifest` input points
to the previous published manifest. Build, signing and tests run in that workflow. It needs the owner's signing
secrets. Once it succeeds, `.github/workflows/stable-release-publication.yml` runs on `workflow_run` and publishes
to R2 (`CLOUDFLARE_R2_*` secrets, bucket and public URL from vars).

Start the release:

```
gh workflow run stable-release.yml -f tag=rc.<N>-v<X.Y.Z>
gh run list --workflow stable-release.yml --limit 3 --json databaseId,headSha,conclusion,status
```

Pass: the Stable Release run for the tag ends with `conclusion: success`. Then the publication run reports success.
The publication run logs the manifest path. Confirm it is served:

```
curl -fsS -o /dev/null -w '%{http_code}\n' "<CLOUDFLARE_R2_PUBLIC_URL>/<manifest-path-from-the-publication-log>"
```

Pass: `200`.

Rollback: this session found no delete or overwrite step in the publication workflow. Publication looks additive,
but the pointer that clients read as "latest" was not traced. The owner confirms that before publishing. A bad
release is rolled back by publishing a corrected version. Retiring the bad one is an owner decision.

---

## Owner decisions this runbook cannot make

1. Data restore point for gate 1, with its timestamp.
2. Backup reference for each rollback file in gate 3, or an explicit decision to accept the gap.
3. Worker name, config and deploy workflow for gate 5.
4. Route list and expected responses for gate 6.
5. Cutover mechanism and sign-off for gate 7.
6. Whether `ocade-account-delete` gets code before this release.
7. Whether `proposed-revokes.sql` is applied, through a reviewed migration.
