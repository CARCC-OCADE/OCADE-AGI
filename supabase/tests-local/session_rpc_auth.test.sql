-- Local-only test for 20261210000500_session_rpc_auth.sql and its .down.sql.
-- Run on a scratch database, from the repo root, after local_stub.sql:
--   psql -d scratch -f supabase/migrations-pending/verify/local_stub.sql
--   psql -d scratch -v ON_ERROR_STOP=1 -f supabase/tests-local/session_rpc_auth.test.sql
-- Everything runs in one transaction and is rolled back. No real session or token is used.
\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean);

-- auth.sessions and auth.uid() as Supabase has them, reduced to the columns the functions touch.
-- refreshed_at is timestamp without time zone, which is why the body uses AT TIME ZONE 'UTC'.
create table auth.sessions (
  id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  refreshed_at timestamp,
  not_after timestamptz,
  aal text,
  user_agent text,
  ip inet
);
-- The caller is whatever sub the test sets in request.jwt.claims. Unset or '{}' means no user.
create or replace function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;

-- Expects the statement to raise insufficient_privilege (42501) and nothing else.
create function pg_temp.expect_denied(stmt text) returns boolean language plpgsql as $$
begin
  execute stmt;
  return false;
exception when insufficient_privilege then
  return true;
end $$;

\set u1 '11111111-1111-4111-8111-111111111111'
\set u2 '22222222-2222-4222-8222-222222222222'
\set s1a 'aaaaaaaa-0000-4000-8000-000000000001'
\set s1b 'aaaaaaaa-0000-4000-8000-000000000002'
\set s1c 'aaaaaaaa-0000-4000-8000-000000000003'
\set s2a 'bbbbbbbb-0000-4000-8000-000000000001'
\set s2b 'bbbbbbbb-0000-4000-8000-000000000002'

insert into auth.sessions (id, user_id, refreshed_at, not_after, aal, user_agent, ip) values
  (:'s1a', :'u1', '2026-12-01 10:00:00', now() + interval '1 day', 'aal1', 'agent-1a', '192.0.2.1'),
  (:'s1b', :'u1', '2026-12-01 11:00:00', now() + interval '1 day', 'aal2', 'agent-1b', '192.0.2.2'),
  (:'s1c', :'u1', '2026-12-01 12:00:00', now() + interval '1 day', 'aal1', 'agent-1c', '192.0.2.3'),
  (:'s2a', :'u2', '2026-12-01 13:00:00', now() + interval '1 day', 'aal1', 'agent-2a', '198.51.100.1'),
  (:'s2b', :'u2', '2026-12-01 14:00:00', now() + interval '1 day', 'aal1', 'agent-2b', '198.51.100.2');

-- Before the migration, the three functions exist with the old definitions and no caller check.
\i supabase/migrations/20260902172411_account_session_authority.sql
\i supabase/migrations/20260902172744_account_session_authority_keep_default.sql
\i supabase/migrations-pending/20261210000500_session_rpc_auth.sql

-- No user JWT: every function raises, and nothing is removed.
insert into results select 'null uid: list raises 42501', pg_temp.expect_denied($$select * from public.ocade_list_account_sessions('11111111-1111-4111-8111-111111111111')$$);
insert into results select 'null uid: revoke_account_session raises 42501', pg_temp.expect_denied($$select public.ocade_revoke_account_session('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')$$);
insert into results select 'null uid: revoke_other raises 42501 (keep given)', pg_temp.expect_denied($$select public.ocade_revoke_other_account_sessions('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000001')$$);
insert into results select 'null uid: revoke_other raises 42501 (keep omitted)', pg_temp.expect_denied($$select public.ocade_revoke_other_account_sessions('11111111-1111-4111-8111-111111111111')$$);
insert into results select 'null uid: no session removed by the refused calls', (select count(*) from auth.sessions) = 5;

-- Signed in as U1 (the JWT sub claim).
select set_config('request.jwt.claims', json_build_object('sub', :'u1')::text, true);
insert into results select 'u1: list returns only u1 sessions', (select count(*) from public.ocade_list_account_sessions(:'u1')) = 3
  and not exists (select 1 from public.ocade_list_account_sessions(:'u1') where session_id not in (:'s1a', :'s1b', :'s1c'));
insert into results select 'u1: list of u2 account returns no rows', (select count(*) from public.ocade_list_account_sessions(:'u2')) = 0;
insert into results select 'u1: list keeps the newest-first order', array(select session_id from public.ocade_list_account_sessions(:'u1')) = array[:'s1c', :'s1b', :'s1a']::uuid[];

-- U1 cannot revoke a U2 session, under either account argument.
insert into results select 'u1: revoke of u2 session with p_user_id u2 removes 0', public.ocade_revoke_account_session(:'u2', :'s2a') = 0;
insert into results select 'u1: revoke of u2 session with p_user_id u1 removes 0', public.ocade_revoke_account_session(:'u1', :'s2a') = 0;
insert into results select 'u1: revoke_other on u2 account removes 0', public.ocade_revoke_other_account_sessions(:'u2') = 0;
insert into results select 'u1: u2 sessions survive the refused revokes', (select count(*) from auth.sessions where user_id = :'u2') = 2;

-- U1 revokes its own session, then keeps one and revokes the rest.
insert into results select 'u1: revoke of own session removes 1', public.ocade_revoke_account_session(:'u1', :'s1b') = 1;
insert into results select 'u1: revoked own session is gone', not exists (select 1 from auth.sessions where id = :'s1b');
-- Each revoke runs in its own statement: a subquery in the same statement would not see its delete.
select public.ocade_revoke_other_account_sessions(:'u1', :'s1a') as removed \gset
insert into results select 'u1: revoke_other keeping s1a removes s1c only', :removed = 1
  and exists (select 1 from auth.sessions where id = :'s1a');
select public.ocade_revoke_other_account_sessions(:'u1') as removed \gset
insert into results select 'u1: revoke_other with keep omitted removes the rest', :removed = 1
  and not exists (select 1 from auth.sessions where user_id = :'u1');
insert into results select 'u1: u2 sessions untouched by u1 revokes', (select count(*) from auth.sessions where user_id = :'u2') = 2;

-- Down: the previous definitions are back. A null uid no longer raises, which is the old behaviour.
\i supabase/migrations-pending/20261210000500_session_rpc_auth.down.sql
select set_config('request.jwt.claims', '', true);
insert into results select 'down: null uid list returns u2 sessions again', (select count(*) from public.ocade_list_account_sessions(:'u2')) = 2;
insert into results select 'down: null uid revoke_account_session of u2 removes 1', public.ocade_revoke_account_session(:'u2', :'s2a') = 1;
insert into results select 'down: revoke_other keeps its DEFAULT NULL (one-argument call works)', public.ocade_revoke_other_account_sessions(:'u2') = 1;
insert into results select 'down: u2 has no sessions left', (select count(*) from auth.sessions where user_id = :'u2') = 0;

select name, case when ok then 'PASS' else 'FAIL' end as result from results order by name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
do $$ begin
  if exists (select 1 from results where not ok) then
    raise exception 'session_rpc_auth: one or more checks failed';
  end if;
end $$;
rollback;
