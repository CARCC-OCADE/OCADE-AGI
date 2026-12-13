-- ocade_read_model_registry: service_role only. NULL when no registry is stored, else the document.
-- Clients get 42501. A non-object document is refused by the table.
-- Run as the migration owner on a database with every supabase/migrations file applied.
-- Never run against production. Everything here is rolled back.
begin;
do $$
declare
  doc jsonb;
begin
  assert not has_function_privilege('anon', 'public.ocade_read_model_registry()'::regprocedure, 'EXECUTE'),
    'anon must not read the model registry';
  assert not has_function_privilege('authenticated', 'public.ocade_read_model_registry()'::regprocedure, 'EXECUTE'),
    'a customer must not read the model registry';

  delete from public.ocade_model_registry;
  set local role service_role;
  assert public.ocade_read_model_registry() is null, 'no stored registry must read as NULL';
  reset role;

  insert into public.ocade_model_registry (id, document) values (1, '{"version":1,"models":[]}');
  set local role service_role;
  doc := public.ocade_read_model_registry();
  assert doc = '{"version":1,"models":[]}'::jsonb, 'the stored document must be returned as written';
  reset role;

  begin
    insert into public.ocade_model_registry (id, document) values (2, '{}');
    raise exception 'a second registry row was accepted';
  exception when check_violation then
    null;
  end;
  begin
    update public.ocade_model_registry set document = '[]'::jsonb where id = 1;
    raise exception 'a non-object registry document was accepted';
  exception when check_violation then
    null;
  end;

  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.ocade_read_model_registry();
    raise exception 'a customer read the model registry';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
end;
$$;
rollback;
select true as model_registry_read_passed;
