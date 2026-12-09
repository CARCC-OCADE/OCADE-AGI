-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207182336
-- name: owner_staff_limits_listing
-- ---- BEGIN STATEMENTS ----
create function public.ocade_owner_staff_limits()
returns table(user_id uuid, email text, role text, chat_session_limit integer, work_session_limit integer,
  shared_session_limit integer, weekly_limit integer, offline_session_limit integer)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
begin
  if not exists(select 1 from public.ocade_staff o where o.user_id=auth.uid()
    and o.role in ('primary_owner','backup_owner')) then
    raise exception 'Owner authorization required' using errcode='insufficient_privilege';
  end if;
  return query
    select s.user_id, a.email::text, s.role, l.chat_session_limit, l.work_session_limit,
           l.shared_session_limit, l.weekly_limit, l.offline_session_limit
      from public.ocade_staff s
      join auth.users a on a.id=s.user_id
      left join public.ocade_staff_usage_limits l on l.user_id=s.user_id
     where s.role not in ('primary_owner','backup_owner')
     order by a.email;
end;
$$;
revoke all on function public.ocade_owner_staff_limits() from public,anon;
grant execute on function public.ocade_owner_staff_limits() to authenticated;