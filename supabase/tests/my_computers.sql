-- Synthetic, rolled-back accounts only.
begin;
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();da uuid:=gen_random_uuid();db uuid:=gen_random_uuid();v jsonb;
begin
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at) values
    (a,a::text||'@computers-fixture.invalid','{}','{}',now()),(b,b::text||'@computers-fixture.invalid','{}','{}',now());
  insert into public.jarvis_devices(id,user_id,name,platform,public_key) values
    (da,a,'A laptop','linux',repeat('a',90)),(db,b,'B laptop','win32',repeat('b',90));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  v:=public.ocade_my_computers();
  assert jsonb_array_length(v)=1 and v->0->>'id'=da::text,'Only own computers are listed';
  assert not (v->0 ? 'public_key') and not (v->0 ? 'publicKey') and not (v->0 ? 'installed_apps'),'No key material or inventories';
  assert public.ocade_revoke_my_computer(db)=false,'A foreign computer cannot be revoked';
  assert (select revoked_at is null from public.jarvis_devices where id=db),'Foreign computer untouched';
  assert public.ocade_revoke_my_computer(da)=true,'Own computer revoked';
  assert public.ocade_revoke_my_computer(da)=false,'Revocation is not repeated';
  assert (public.ocade_my_computers()->0->>'revokedAt') is not null;
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  begin
    perform public.ocade_my_computers();
    raise exception 'Anonymous listed computers';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
select true as my_computers_isolation_passed;
