-- Cascade proof for ocade-account-delete (the purge job deletes the auth user, and nothing else).
--
-- Checks every public foreign key that references auth.users(id). Each one must either:
--   * be ON DELETE CASCADE ('c'), so deleting the auth user removes the row, or
--   * be on the purge_exceptions list below, with the exact delete action the schema has today and a
--     stated reason. A non-cascade key that is not listed fails the test, and so does a listed key that
--     has changed action or no longer exists.
--
-- Also: profiles.id must cascade (the purge finds accounts through profiles.deletion_requested_at).
-- A self-check adds a non-cascade key inside a savepoint and confirms the checker reports it.
--
-- Run on a fresh, empty scratch database, never on a live project. Order:
--   createdb scratch
--   psql -d scratch -f supabase/functions-pending/ocade-account-delete/local-platform-stub.sql
--   for f in supabase/migrations/*.sql supabase/migrations-pending/*.sql; do
--     case "$f" in *.down.sql) continue;; esac; psql -d scratch -f "$f"; done
--   psql -d scratch -v ON_ERROR_STOP=1 -f supabase/tests-local/account_delete_cascade.test.sql
--   psql -d scratch -v ON_ERROR_STOP=1 -v strict_purge=1 -f supabase/tests-local/account_delete_cascade.test.sql
-- The stub is a local stand-in for the Supabase auth, storage and vault schemas. The migration files are
-- snapshots: seven of them fail to load on the stub, and six have no SQL at all (see the README).
-- The strict form also fails while a listed exception blocks the purge (blocks_purge = true).
-- Everything runs in one transaction and is rolled back. No data is written.
\set ON_ERROR_STOP 1
begin;
create temp table cascade_results (name text, ok boolean, detail text);
create temp table test_settings (strict boolean not null);

\if :{?strict_purge}
insert into test_settings values (:strict_purge = 1);
\else
insert into test_settings values (false);
\endif

-- The exceptions. Each row is a public foreign key to auth.users that does not cascade, by design.
-- blocks_purge = true means deleting that auth user FAILS while the referencing row exists (RESTRICT or
-- NO ACTION). Those rows are open blockers; the purge reports them as failed and never deletes the account.
create temp table purge_exceptions (
  table_name text not null,
  column_name text not null,
  expected_action "char" not null,
  blocks_purge boolean not null,
  reason text not null,
  primary key (table_name, column_name)
);

insert into purge_exceptions (table_name, column_name, expected_action, blocks_purge, reason) values
  ('public.compliance_audit_log', 'user_id', 'n', false, 'Compliance audit rows outlive the account. The user link is cleared.'),
  ('public.ocade_entitlement_grants', 'granted_by', 'r', true, 'OPEN BLOCKER: a grant made by this user is RESTRICT. Reassign or clear the grant before the purge can delete this user.'),
  ('public.ocade_entitlement_grants', 'revoked_by', 'n', false, 'Entitlement history keeps the grant. The revoker link is cleared.'),
  ('public.ocade_service_controls', 'changed_by', 'n', false, 'Service control state keeps its value. The staff link is cleared.'),
  ('public.ocade_service_control_events', 'changed_by', 'n', false, 'Service control audit events keep their record. The actor link is cleared.'),
  ('public.ocade_admin_actions', 'actor', 'n', false, 'Admin audit trail keeps the action. The actor link is cleared.'),
  ('public.ocade_admin_actions', 'target_user', 'n', false, 'Admin audit trail keeps the action. The target link is cleared.'),
  ('public.ocade_staff', 'granted_by', 'n', false, 'Staff row stays. The granter link is cleared.'),
  ('public.ocade_staff_invites', 'accepted_by', 'n', false, 'Invite history keeps the invite. The acceptor link is cleared.'),
  ('public.ocade_staff_invites', 'invited_by', 'n', false, 'Invite history keeps the invite. The inviter link is cleared.'),
  ('public.ocade_support_cases', 'opened_by', 'n', false, 'Support case stays with the customer. The staff opener link is cleared (customer cascades).');

-- Every public foreign key that references auth.users, with its delete action.
create function pg_temp.user_foreign_keys()
returns table (table_name text, column_name text, action "char")
language sql stable as $$
  select format('%I.%I', n.nspname, t.relname), a.attname::text, k.confdeltype
    from pg_constraint k
    join pg_class t on t.oid = k.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
   where k.contype = 'f'
     and k.confrelid = 'auth.users'::regclass
     and n.nspname = 'public'
$$;

-- Everything the checker rejects: a non-cascade key that is not listed, a listed key whose action
-- changed, and a listed key that no longer exists.
create function pg_temp.purge_violations()
returns table (table_name text, column_name text, status text)
language sql stable as $$
  with fks as (select * from pg_temp.user_foreign_keys()),
  judged as (
    select f.table_name, f.column_name,
           case when f.action = 'c' then 'cascade'
                when e.table_name is null then 'UNLISTED'
                when e.expected_action <> f.action then 'ACTION CHANGED'
                else 'exception' end as status
      from fks f
      left join purge_exceptions e on e.table_name = f.table_name and e.column_name = f.column_name
  ),
  stale as (
    select e.table_name, e.column_name, 'STALE EXCEPTION (no such foreign key)'::text as status
      from purge_exceptions e
     where not exists (select 1 from fks f where f.table_name = e.table_name and f.column_name = e.column_name)
  )
  select j.table_name, j.column_name, j.status from judged j where j.status not in ('cascade', 'exception')
  union all
  select s.table_name, s.column_name, s.status from stale s
$$;

-- 1. The inventory is not empty and profiles (the account row the purge reads) cascades.
insert into cascade_results
  select 'inventory: public foreign keys to auth.users are found', count(*) > 0, count(*)::text || ' keys'
    from pg_temp.user_foreign_keys();
insert into cascade_results
  select 'profiles.id cascades from auth.users', exists (
    select 1 from pg_temp.user_foreign_keys() where table_name = 'public.profiles' and column_name = 'id' and action = 'c'
  ), '';

-- 2. Every key cascades, or is an exception with its expected action; no stale exception remains.
insert into cascade_results
  select 'no unlisted, changed or stale purge exception',
         not exists (select 1 from pg_temp.purge_violations()),
         coalesce((select string_agg(table_name || '.' || column_name || ' ' || status, '; ') from pg_temp.purge_violations()), 'none');

-- 3. Open blockers: listed, but a deletion of the auth user still fails while they exist. Fail only when
--    strict_purge=1, which is the gate before the purge job is scheduled.
insert into cascade_results
  select 'no open purge blocker (strict_purge=1 only)',
         not (select strict from test_settings) or not exists (select 1 from purge_exceptions where blocks_purge),
         coalesce((select string_agg(table_name || '.' || column_name, ', ') from purge_exceptions where blocks_purge), 'none');

-- 4. Self-check: a non-cascade key added inside a savepoint is reported as UNLISTED, and a stale
--    exception is reported as STALE. The answers are captured with \gset before the rollback, because
--    rows written after the savepoint are rolled back with it. Results are recorded after the rollback.
savepoint self_check;
create table public.account_delete_probe (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete no action
);
insert into purge_exceptions values ('public.account_delete_never_existed', 'user_id', 'n', false, 'self-check only');
select exists (
  select 1 from pg_temp.purge_violations() where table_name = 'public.account_delete_probe' and status = 'UNLISTED'
)::text as probe_reported \gset
select exists (
  select 1 from pg_temp.purge_violations() where table_name = 'public.account_delete_never_existed' and status like 'STALE%'
)::text as stale_reported \gset
rollback to savepoint self_check;

insert into cascade_results values
  ('self-check: an unlisted no-action key is reported', :'probe_reported'::boolean, ''),
  ('self-check: a stale exception is reported', :'stale_reported'::boolean, '');
insert into cascade_results
  select 'after self-check: the checker is clean again', not exists (select 1 from pg_temp.purge_violations()), '';

-- Output: the inventory, then each check.
select table_name, column_name, case action when 'c' then 'cascade' when 'n' then 'set null' when 'r' then 'restrict' when 'a' then 'no action' else action::text end as delete_action
  from pg_temp.user_foreign_keys() order by table_name, column_name;
select name, case when ok then 'PASS' else 'FAIL' end as result, detail from cascade_results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from cascade_results;

do $$
begin
  if exists (select 1 from cascade_results where not ok) then
    raise exception 'account_delete_cascade: one or more checks failed';
  end if;
end $$;
rollback;
