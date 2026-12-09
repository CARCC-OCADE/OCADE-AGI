-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20261207164707
-- name: percentage_usage_view
-- ---- BEGIN STATEMENTS ----
create function private.ocade_percentage_window(p_kind text,p_used_hundredths numeric,p_limit bigint,p_reset timestamptz)
returns jsonb language sql immutable set search_path='' as $$
  select case when p_limit is null then jsonb_build_object('kind',p_kind,'unlimited',true,'resetsAt',p_reset)
  else jsonb_build_object('kind',p_kind,'unlimited',false,
    'usedPercentage',case when p_limit=0 then 100 else least(100,greatest(0,round(p_used_hundredths/p_limit,2))) end,
    'remainingPercentage',case when p_limit=0 then 0 else greatest(0,least(100,100-round(p_used_hundredths/p_limit,2))) end,
    'resetsAt',p_reset)end;
$$;
revoke all on function private.ocade_percentage_window(text,numeric,bigint,timestamptz) from public,anon,authenticated;

create function public.ocade_my_usage() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();p record;a timestamptz;ss timestamptz;ws timestamptz;
  chat numeric;work numeric;weekly numeric;offline numeric;windows jsonb;
begin
  if u is null then raise exception 'Authentication required' using errcode='insufficient_privilege';end if;
  select * into p from private.ocade_policy_for_user(u);
  if p.unlimited then return jsonb_build_object('plan',p.tier,'unlimited',true,'windows','[]'::jsonb);end if;
  select created_at into a from public.profiles where id=u;
  if a is null then raise exception 'Account unavailable';end if;
  ss:=a+floor(greatest(0,extract(epoch from(statement_timestamp()-a)))/23280)*interval '23280 seconds';
  ws:=a+floor(greatest(0,extract(epoch from(statement_timestamp()-a)))/604800)*interval '604800 seconds';
  select coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end)
    filter(where r.session_window_start=ss and r.surface='chat'),0),
    coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end)
    filter(where r.session_window_start=ss and r.surface='jarvis'),0),
    coalesce(sum(case when r.status='reserved' then r.reserved_hundredths else r.charged_hundredths end)
    filter(where r.week_window_start=ws),0) into chat,work,weekly from public.ocade_generation_permits r
    where r.user_id=u and(r.status='succeeded' or(r.status='reserved' and r.expires_at>statement_timestamp()));
  select coalesce(sum(case when l.status in('pending_signature','active','preissued') and l.expires_at>statement_timestamp()
    then l.allocated_hundredths else l.consumed_hundredths end),0)into offline
    from public.ocade_device_usage_leases l where l.user_id=u and l.session_window_start=ss;
  if p.shared_session then windows:=jsonb_build_array(private.ocade_percentage_window('online_session',chat+work,p.chat_limit,ss+interval '388 minutes'));
  else windows:=jsonb_build_array(private.ocade_percentage_window('chat_session',chat,p.chat_limit,ss+interval '388 minutes'),
    private.ocade_percentage_window('work_session',work,p.work_limit,ss+interval '388 minutes'));end if;
  windows:=windows||jsonb_build_array(private.ocade_percentage_window('online_week',weekly,p.week_limit,ws+interval '7 days'),
    private.ocade_percentage_window('offline_session',offline,p.offline_limit,ss+interval '388 minutes'));
  return jsonb_build_object('plan',p.tier,'monthlyPriceInr',case when p.tier='pro' then 1888 else 0 end,
    'unlimited',false,'windows',windows);
end;
$$;
revoke all on function public.ocade_my_usage() from public,anon;
grant execute on function public.ocade_my_usage() to authenticated;
