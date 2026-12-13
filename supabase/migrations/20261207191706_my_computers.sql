-- Account-scoped view of paired computers (Companion devices) for the account portal.
-- Additive: two functions. Public keys, installed-app inventories and request counters never leave the table.
create function public.ocade_my_computers() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null then raise exception 'Authentication required' using errcode='insufficient_privilege';end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'platform',d.platform,
      'kind',d.kind,'softwareVersion',d.software_version,'createdAt',d.created_at,'lastSeenAt',d.last_seen_at,
      'revokedAt',d.revoked_at) order by d.created_at desc)
    from public.jarvis_devices d where d.user_id=u),'[]'::jsonb);
end;
$$;
revoke all on function public.ocade_my_computers() from public,anon;
grant execute on function public.ocade_my_computers() to authenticated;

create function public.ocade_revoke_my_computer(p_device uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null then raise exception 'Authentication required' using errcode='insufficient_privilege';end if;
  update public.jarvis_devices set revoked_at=now() where id=p_device and user_id=u and revoked_at is null;

  return found;
end;
$$;
revoke all on function public.ocade_revoke_my_computer(uuid) from public,anon;
grant execute on function public.ocade_revoke_my_computer(uuid) to authenticated;
