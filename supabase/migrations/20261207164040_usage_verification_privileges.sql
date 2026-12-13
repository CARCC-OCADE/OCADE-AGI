revoke all on function private.ocade_acquire_generation_permit_verification(uuid,text,text,text,text,bigint,bigint,bigint) from public,anon,authenticated;
revoke all on function private.ocade_allocate_offline_usage_verification(uuid,uuid,text,text,text,text,bigint,bigint,bigint,boolean) from public,anon,authenticated;
grant execute on function private.ocade_acquire_generation_permit_verification(uuid,text,text,text,text,bigint,bigint,bigint),private.ocade_allocate_offline_usage_verification(uuid,uuid,text,text,text,text,bigint,bigint,bigint,boolean) to service_role;
