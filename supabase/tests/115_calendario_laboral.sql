-- Calendario laboral (20261229150000). Solo datos ficticios. Todo con las funciones reales de la app.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000af01'), ('00000000-0000-0000-0000-00000000af02'),
  ('00000000-0000-0000-0000-00000000af03'), ('00000000-0000-0000-0000-00000000af04'), ('00000000-0000-0000-0000-00000000af05');
insert into public.usuarios(id,nombre,rol,activo) values
 ('00000000-0000-0000-0000-00000000af01','Administración ficticia','administracion',true),
 ('00000000-0000-0000-0000-00000000af02','Oficina ficticia','oficina',true),
 ('00000000-0000-0000-0000-00000000af03','Técnico A ficticio','tecnico',true),
 ('00000000-0000-0000-0000-00000000af04','Técnico B ficticio','tecnico',true),
 ('00000000-0000-0000-0000-00000000af05','Persona de baja ficticia','tecnico',false);
create function pg_temp.entrar(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000af' || p, 'role', 'authenticated')::text, true) $$;
create function pg_temp.mas(x text, k uuid default gen_random_uuid()) returns integer language sql as $$ select public.fn_calendario_anadir(k, x::jsonb) $$;

-- Permisos
select ok(not has_table_privilege('anon','public.dias_no_laborables','select'), '1. anon no lee');
select ok(has_table_privilege('authenticated','public.dias_no_laborables','select') and not has_table_privilege('authenticated','public.dias_no_laborables','insert')
  and not has_table_privilege('authenticated','public.dias_no_laborables','update') and not has_table_privilege('authenticated','public.dias_no_laborables','delete'), '2. con sesión solo se lee');
select is((select count(*)::int from pg_proc p where p.proname in ('fn_calendario_anadir','fn_calendario_quitar') and has_function_privilege('anon', p.oid, 'execute')), 0, '3. anon no llama a las funciones');
select is((select count(*)::int from pg_proc where proname in ('fn_calendario_anadir','fn_calendario_quitar') and prosecdef and 'search_path=""' = any (proconfig)), 2, '4. con search_path vacío');

-- Añadir
select pg_temp.entrar('01'); set local role authenticated;
select is(pg_temp.mas('[{"desde":"2031-01-06","nombre":"  Festivo   ficticio "},{"persona":"00000000-0000-0000-0000-00000000af03","desde":"2031-08-01","hasta":"2031-08-31"},{"persona":"00000000-0000-0000-0000-00000000af04","desde":"2031-07-01"}]',
  '00000000-0000-4000-8000-00000000af10'), 3, '5. añade varios de una vez');
select is(pg_temp.mas('[{"desde":"2031-01-06","nombre":"  Festivo   ficticio "},{"persona":"00000000-0000-0000-0000-00000000af03","desde":"2031-08-01","hasta":"2031-08-31"},{"persona":"00000000-0000-0000-0000-00000000af04","desde":"2031-07-01"}]',
  '00000000-0000-4000-8000-00000000af10'), 3, '6. repetir la misma operación devuelve lo mismo');
select is((select count(*)::int from public.dias_no_laborables), 3, '7. sin duplicar');
select is((select nombre || ' ' || desde || ' ' || hasta from public.dias_no_laborables where persona is null), 'Festivo ficticio 2031-01-06 2031-01-06', '8. nombre limpio y un solo día si no hay «hasta»');
select is(pg_temp.mas('[{"desde":"2031-01-06","nombre":"Otro nombre"},{"desde":"2031-12-25","nombre":"Otro ficticio"}]'), 1, '9. los que ya están no se repiten');
select throws_ok($$ select pg_temp.mas('[{"desde":"2031-01-07"}]') $$, 'Un día de toda la empresa necesita un nombre', '10. de la empresa, con nombre');
select throws_ok($$ select pg_temp.mas('[{"persona":"00000000-0000-0000-0000-00000000af03","desde":"2031-01-07","nombre":"motivo"}]') $$, 'De una persona no se guarda el motivo: solo los días', '11. de una persona, sin motivo');
select throws_ok($$ select pg_temp.mas('[{"desde":"2031-02-02","nombre":"Uno"},{"desde":"2031-01-07","hasta":"2031-01-06","nombre":"Dos"}]') $$, 'El último día (06/01/2031) es anterior al primero (07/01/2031)', '12. fechas al revés, no');
select is((select count(*)::int from public.dias_no_laborables where desde = '2031-02-02'), 0, '13. si uno falla, no entra ninguno');
select throws_ok($$ select pg_temp.mas('[{"desde":"mañana","nombre":"Uno"}]') $$, 'Falta la fecha de un día, o no es una fecha', '14. una fecha que no lo es');
select throws_ok($$ select pg_temp.mas('[{"desde":"2031-01-01","hasta":"2033-01-01","nombre":"Uno"}]') $$, 'Son demasiados días seguidos: un año como mucho', '15. un año como mucho');
select throws_ok($$ select pg_temp.mas('[]') $$, 'Faltan los días que añadir (400 como mucho de una vez)', '16. vacío, no');
select throws_ok($$ select pg_temp.mas('[{"desde":"2031-01-07","nombre":"Uno","motivo":"x"}]') $$, 'Un día trae campos desconocidos', '17. ningún campo de más');
select throws_ok($$ select pg_temp.mas('[{"persona":"00000000-0000-0000-0000-00000000afff","desde":"2031-01-07"}]') $$, 'Esa persona no existe', '18. una persona que no existe');

-- Quién ve y quién cambia
reset role; select pg_temp.entrar('02'); set local role authenticated;
select is((select count(*)::int from public.dias_no_laborables), 4, '19. oficina los ve todos');
select throws_ok($$ select pg_temp.mas('[{"desde":"2031-01-07","nombre":"Uno"}]') $$, 'Solo administración cambia el calendario laboral', '20. pero no los cambia');
reset role; select pg_temp.entrar('03'); set local role authenticated;
select is((select count(*) filter (where persona is null) || '/' || count(*) filter (where persona = auth.uid()) || '/' || count(*) from public.dias_no_laborables), '2/1/3', '21. el técnico ve los de la empresa y los suyos, no los de otro');
select throws_ok($$ select public.fn_calendario_quitar(gen_random_uuid(), 1) $$, 'Solo administración cambia el calendario laboral', '22. ni quita nada');
reset role; select pg_temp.entrar('05'); set local role authenticated;
select is((select count(*)::int from public.dias_no_laborables), 0, '23. quien está de baja no ve nada');

-- Quitar
reset role; select pg_temp.entrar('01'); set local role authenticated;
select lives_ok($$ select public.fn_calendario_quitar('00000000-0000-4000-8000-00000000af11', (select id from public.dias_no_laborables where desde = '2031-01-06')) $$, '24. administración lo quita');
select is((select count(*)::int from public.dias_no_laborables where desde = '2031-01-06' and quitado_en is not null and quitado_por = auth.uid()), 1, '25. sin borrarlo');
select throws_ok($$ select public.fn_calendario_quitar(gen_random_uuid(), (select id from public.dias_no_laborables where desde = '2031-01-06')) $$, 'Ese día ya no está en el calendario: actualiza la pantalla', '26. dos veces, no');
select is(pg_temp.mas('[{"desde":"2031-01-06","nombre":"Festivo ficticio"}]'), 1, '27. y se puede volver a poner');
reset role;
select is((select count(*)::int from public.eventos where tipo in ('calendario_anadir', 'calendario_quitar') and datos::text ~ '(2031|ficticio|af0[34])'), 0, '28. el historial no repite de quién son ni qué días');
select * from finish();
rollback;
