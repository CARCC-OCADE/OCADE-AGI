-- Synthetic, rolled-back accounts only.
begin;
do $$
declare o uuid:=gen_random_uuid();s uuid:=gen_random_uuid();c uuid:=gen_random_uuid();n integer;
begin
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at) values
    (o,o::text||'@owner-fixture.invalid','{}','{}',now()),(s,s::text||'@owner-fixture.invalid','{}','{}',now()),
    (c,c::text||'@owner-fixture.invalid','{}','{}',now());
  insert into public.ocade_staff(user_id,role) values(o,'backup_owner'),(s,'operations');
  insert into public.ocade_staff_usage_limits(user_id,chat_session_limit,work_session_limit,shared_session_limit,weekly_limit,offline_session_limit)
    values(s,5,6,null,7,8);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated')::text,true);
  select count(*) into n from public.ocade_owner_staff_limits() where user_id=s and chat_session_limit=5 and offline_session_limit=8;
  assert n=1,'Owner sees staff limits';
  assert not exists(select 1 from public.ocade_owner_staff_limits() where user_id in(o,c)),'Owners and customers are not listed as editable staff';
  perform public.ocade_set_staff_usage_limits(s,11,12,null,13,14);
  assert exists(select 1 from public.ocade_owner_staff_limits() where user_id=s and chat_session_limit=11 and weekly_limit=13),'Owner edit is visible';
  begin
    perform public.ocade_set_staff_usage_limits(c,1,1,null,1,1);
    raise exception 'Non-staff target accepted';
  exception when foreign_key_violation then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
  begin
    perform public.ocade_owner_staff_limits();
    raise exception 'Staff listed limits';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
  begin
    perform public.ocade_owner_staff_limits();
    raise exception 'Customer listed limits';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
select true as owner_staff_limits_listing_and_boundaries_passed;
