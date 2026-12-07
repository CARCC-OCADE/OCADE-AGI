-- All accounts and usage below are synthetic and rolled back; no model calls.
begin;
do $$
declare f uuid:=gen_random_uuid();p uuid:=gen_random_uuid();s uuid:=gen_random_uuid();r record;first_id uuid;w timestamptz;sw timestamptz;g integer:=0;j integer;v_old timestamptz;v_view jsonb;
begin
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at) values
    (f,f::text||'@quota-fixture.invalid','{}','{"production_verification":true}',now()-interval '6 days'),
    (p,p::text||'@quota-fixture.invalid','{}','{}',now()-interval '6 days'),(s,s::text||'@quota-fixture.invalid','{}','{}',now()-interval '6 days');
  assert not exists(select 1 from private.ocade_usage_unlimited(f)), 'Editable user metadata cannot grant unlimited access';
  insert into public.ocade_entitlement_grants(user_id,granted_by,tier,reason,starts_at,ends_at)
    values(p,f,'pro','Rolled-back quota verification',now()-interval '1 minute',now()+interval '1 day');
  for j in 1..28 loop
    select * into r from private.ocade_acquire_generation_permit_verification(f,'free-chat-'||j,'free-chat-'||j,'chat','pro',999999,null,100);
    assert r.outcome='granted','Free Chat must allow exactly 28';
    if j=1 then first_id:=r.permit_id;end if;
  end loop;
  select * into r from private.ocade_acquire_generation_permit_verification(f,'free-chat-29','free-chat-29','chat','pro',999999,null,100);
  assert r.outcome='session_exhausted','Caller-supplied tier and limits must not bypass the 28 cap';
  select * into r from private.ocade_acquire_generation_permit_verification(f,'free-chat-1','free-chat-1','chat','free',999999,null,100);
  assert r.permit_id=first_id and(select count(*)=28 from public.ocade_generation_permits where user_id=f),'Retries must reuse the same reservation';
  assert public.ocade_claim_generation_transport(f,first_id,'free-chat-1','free-chat-1','chat');
  assert not public.ocade_claim_generation_transport(f,first_id,'free-chat-1','free-chat-1','chat'),'A retry cannot execute twice';
  perform public.ocade_finalize_generation_permit(f,'free-chat-1',100);
  perform public.ocade_finalize_generation_permit(f,'free-chat-1',100);
  assert(select charged_hundredths=100 from public.ocade_generation_permits where id=first_id),'Finalization must charge once';
  for j in 1..8 loop
    select * into r from private.ocade_acquire_generation_permit_verification(f,'free-work-'||j,'free-work-'||j,'jarvis','free',999999,null,100);
    assert r.outcome='granted','Free Work has a separate eight-use session';
  end loop;
  select * into r from private.ocade_acquire_generation_permit_verification(f,'free-work-9','free-work-9','jarvis','free',999999,null,100);
  assert r.outcome='session_exhausted';
  select session_window_start,week_window_start into sw,w from public.ocade_generation_permits where id=first_id;
  assert r.session_reset_at=sw+interval '388 minutes','Reset must be 6h 28m';
  for j in 1..192 loop
    if(j-1)%8=0 then
      g:=g+1;v_old:=sw-g*interval '388 minutes';
      update public.ocade_generation_permits set status='succeeded',charged_hundredths=100,
        session_window_start=v_old,session_reset_at=v_old+interval '388 minutes',
        issued_at=v_old+interval '1 second',expires_at=v_old+interval '30 minutes',
        finalized_at=v_old+interval '2 seconds',transport_claimed_at=v_old+interval '1 second'
        where user_id=f and session_window_start=sw;
    end if;
    select * into r from private.ocade_acquire_generation_permit_verification(f,'free-week-'||j,'free-week-'||j,case when j%2=0 then 'chat' else 'jarvis' end,'free',999999,null,100);
    assert r.outcome='granted','Free shared week must allow 228 across sessions';
  end loop;
  select * into r from private.ocade_acquire_generation_permit_verification(f,'free-week-over','free-week-over','chat','free',999999,null,100);
  assert r.outcome='week_exhausted','Free Chat and Work share the 228 weekly allowance';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',f,'role','authenticated')::text,true);
  v_view:=public.ocade_my_usage();
  assert v_view->'windows' @> '[{"kind":"online_week","usedPercentage":100,"remainingPercentage":0}]'::jsonb;
  assert not((v_view->'windows'->0)?'used') and not((v_view->'windows'->0)?'allowance'),'Customer usage must use percentages, not raw counts';
  assert private.ocade_check_offline_quota(f,sw,10000),'Online exhaustion must not spend Offline allowance';
  assert not private.ocade_check_offline_quota(f,sw,10001),'Free Offline allowance is exactly 100';

  for j in 1..88 loop
    select * into r from private.ocade_acquire_generation_permit_verification(p,'pro-session-'||j,'pro-session-'||j,case when j%2=0 then 'chat' else 'jarvis' end,'free',999999,null,100);
    assert r.outcome='granted';
  end loop;
  select session_window_start into sw from public.ocade_generation_permits where user_id=p limit 1;
  select * into r from private.ocade_acquire_generation_permit_verification(p,'pro-session-over','pro-session-over','chat','free',999999,null,100);
  assert r.outcome='session_exhausted','Pro has one shared 88, not 88 per surface';
  g:=0;
  for j in 1..740 loop
    if(j-1)%88=0 then
      g:=g+1;v_old:=sw-g*interval '388 minutes';
      update public.ocade_generation_permits set status='succeeded',charged_hundredths=100,
        session_window_start=v_old,session_reset_at=v_old+interval '388 minutes',
        issued_at=v_old+interval '1 second',expires_at=v_old+interval '30 minutes',
        finalized_at=v_old+interval '2 seconds',transport_claimed_at=v_old+interval '1 second'
        where user_id=p and session_window_start=sw;
    end if;
    select * into r from private.ocade_acquire_generation_permit_verification(p,'pro-week-'||j,'pro-week-'||j,case when j%2=0 then 'chat' else 'jarvis' end,'free',999999,null,100);
    assert r.outcome='granted','Pro shared week must allow 828 across sessions';
  end loop;
  select * into r from private.ocade_acquire_generation_permit_verification(p,'pro-week-over','pro-week-over','jarvis','free',999999,null,100);
  assert r.outcome='week_exhausted';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true);
  v_view:=public.ocade_my_usage();
  assert v_view->>'monthlyPriceInr'='1888';
  assert v_view->'windows' @> '[{"kind":"online_week","usedPercentage":100,"remainingPercentage":0},{"kind":"offline_session","unlimited":true}]'::jsonb;
  assert private.ocade_check_offline_quota(p,sw,100000000),'Pro Offline is independent and unlimited';
  insert into public.ocade_staff(user_id,role) values(s,'operations');
  insert into public.ocade_staff_usage_limits(user_id,chat_session_limit,work_session_limit,shared_session_limit,weekly_limit,offline_session_limit)
    values(s,1,2,null,3,4);
  select * into r from private.ocade_policy_for_user(s);
  assert r.chat_limit=1 and r.work_limit=2 and r.week_limit=3 and r.offline_limit=4,'Staff limits are owner-configurable';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
  begin
    perform public.ocade_set_staff_usage_limits(s,999,999,999,999,999);
    raise exception 'Staff changed their own limits';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
select true as free_pro_shared_quotas_offline_isolation_retry_and_staff_boundaries_passed;
