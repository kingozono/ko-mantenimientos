-- Tipos de servicio en Datos (20261224120000). Solo datos ficticios 9001. Todo con las funciones reales de la app.
begin;
create extension if not exists pgtap with schema extensions;
select plan(70);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ae01'), ('00000000-0000-0000-0000-00000000ae02'),
  ('00000000-0000-0000-0000-00000000ae03'), ('00000000-0000-0000-0000-00000000ae04');
insert into public.usuarios(id,nombre,rol,activo) values
 ('00000000-0000-0000-0000-00000000ae01','Administración ficticia','administracion',true),
 ('00000000-0000-0000-0000-00000000ae02','Oficina ficticia','oficina',true),
 ('00000000-0000-0000-0000-00000000ae03','Técnico ficticio','tecnico',true),
 ('00000000-0000-0000-0000-00000000ae04','Persona de baja ficticia','oficina',false);
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'01' from public.clientes;
insert into public.planes(id,centro_id,periodicidad_meses,donde_se_hace)
  select '9001-01-0' || n, id, 12, case when n = 3 then 'CENTRO' else 'TALLER' end from public.centros cross join generate_series(1, 6) n;
create function pg_temp.donde(p text) returns text language sql as $$ select coalesce(modalidad_sat, '-') || '/' || donde_se_hace from public.planes where id = p $$;
create function pg_temp.entrar(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000ae' || p, 'role', 'authenticated')::text, true) $$;

-- La carga inicial
select results_eq($$ select codigo, nombre, donde_se_hace, movimiento, activo from public.tipos_servicio order by orden $$,
  $$ values ('RUTA_CENTRO','SAT Ruta Centro','CENTRO','NO_SE_MUEVE',true), ('RUTA_TALLER','SAT Ruta Taller','TALLER','TECNICO',true),
            ('MENSAJERIA','SAT Mensajería','TALLER','AGENCIA',true), ('TALLER','SAT Taller','TALLER','CLIENTE',true),
            ('REMOTO','SAT Remoto','REMOTO','NO_SE_MUEVE',true) $$, '1. Los cinco de siempre, con sus códigos y parámetros');
select is((select count(*)::int from public.tipos_servicio where explicacion is null), 0, '2. Todos con su explicación');
select fk_ok('public','planes','modalidad_sat','public','tipos_servicio','codigo', '3. planes.modalidad_sat apunta a tipos_servicio');
select is((select count(*)::int from pg_constraint where conname = 'planes_modalidad_sat_valida'), 0, '4. Ya no hay lista fija');

-- Permisos
select ok(not has_table_privilege('anon','public.tipos_servicio','select') and not has_table_privilege('anon','public.v_tipos_servicio','select'), '5. anon no lee ni la tabla ni la vista');
select ok(has_table_privilege('authenticated','public.tipos_servicio','select')
  and not has_table_privilege('authenticated','public.tipos_servicio','insert') and not has_table_privilege('authenticated','public.tipos_servicio','update')
  and not has_table_privilege('authenticated','public.tipos_servicio','delete') and not has_table_privilege('authenticated','public.tipos_servicio','truncate'), '6. Con sesión solo se lee');
select ok(not has_function_privilege('anon','public.fn_tipo_servicio_guardar(uuid,jsonb,uuid,text)','execute')
  and has_function_privilege('authenticated','public.fn_tipo_servicio_guardar(uuid,jsonb,uuid,text)','execute'), '7. La función, solo con sesión');
select ok(not has_function_privilege('authenticated','public.fn_plan_tipo_servicio()','execute')
  and not has_function_privilege('authenticated','public.fn_tipo_servicio_normalizar(text,text)','execute')
  and not has_function_privilege('anon','public.fn_plan_tipo_servicio()','execute'), '8. Las internas no se llaman desde fuera');
select is((select count(*)::int from pg_proc where proname in ('fn_tipo_servicio_guardar','fn_plan_tipo_servicio','fn_tipo_servicio_normalizar')
  and 'search_path=""' = any (proconfig)), 3, '9. Todas con search_path vacío');

select pg_temp.entrar('02'); set local role authenticated;
select is((select count(*)::int from public.tipos_servicio), 5, '10. La oficina los lee');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(), '{"nombre":"Otro","donde_se_hace":"CENTRO","movimiento":"NO_SE_MUEVE"}') $$,
  'P0001', 'Solo administración crea o cambia tipos de servicio', '11. La oficina no los crea');
select throws_ok($$ insert into public.tipos_servicio (codigo,nombre,donde_se_hace,movimiento,orden) values ('X','X','CENTRO','NO_SE_MUEVE',1) $$, '42501', null, '12. Ni escribiendo directamente');
reset role; select pg_temp.entrar('03'); set local role authenticated;
select is((select count(*)::int from public.v_tipos_servicio), 5, '13. El técnico los lee');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(), '{"codigo":"TALLER","activo":false}') $$,
  'P0001', 'Solo administración crea o cambia tipos de servicio', '14. El técnico no los cambia');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(), '{"codigo":"TALLER","activo":false}', '00000000-0000-0000-0000-00000000ae01') $$,
  null, null, '15. Tampoco diciendo que es otra persona');
reset role; select pg_temp.entrar('04'); set local role authenticated;
select is((select count(*)::int from public.tipos_servicio), 0, '16. Quien está de baja no lee nada');
reset role;

-- El tipo manda en «Dónde se hace»
select pg_temp.entrar('01'); set local role authenticated;
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110001','planes','9001-01-01','{"modalidad_sat":"RUTA_CENTRO"}','{"modalidad_sat":null}') $$,
  '17. La app anterior manda solo el tipo');
select is(pg_temp.donde('9001-01-01'), 'RUTA_CENTRO/CENTRO', '18. y «Dónde se hace» pasa a CENTRO');
reset role;
select results_eq($$ select autor, datos -> 'campos' -> 'donde_se_hace' ->> 'antes', datos -> 'campos' -> 'donde_se_hace' ->> 'despues' from public.eventos
  where registro_id = '9001-01-01' and datos ? 'por_tipo_servicio' $$,
  $$ values ('00000000-0000-0000-0000-00000000ae01'::uuid, 'TALLER', 'CENTRO') $$, '19. Queda en el historial del plan, con su autor');
set local role authenticated;
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110002','planes','9001-01-02','{"modalidad_sat":"RUTA_CENTRO","donde_se_hace":"CENTRO"}','{"modalidad_sat":null,"donde_se_hace":"TALLER"}') $$,
  '20. La app nueva manda los dos');
select is(pg_temp.donde('9001-01-02'), 'RUTA_CENTRO/CENTRO', '21. y quedan los dos');
reset role;
select is((select count(*)::int from public.eventos where registro_id = '9001-01-02'), 1, '22. con un solo evento');
set local role authenticated;
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110003','planes','9001-01-03','{"modalidad_sat":"MENSAJERIA"}','{"modalidad_sat":null}') $$, '23. De centro a mensajería');
select is(pg_temp.donde('9001-01-03'), 'MENSAJERIA/TALLER', '24. pasa a TALLER');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110004','planes','9001-01-03','{"modalidad_sat":"RUTA_CENTRO","donde_se_hace":"TALLER"}','{"modalidad_sat":"MENSAJERIA","donde_se_hace":"TALLER"}') $$, '25. Si lo pedido se contradice');
select is(pg_temp.donde('9001-01-03'), 'RUTA_CENTRO/CENTRO', '26. manda el tipo');
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'planes','9001-01-03','{"donde_se_hace":"TALLER"}','{"donde_se_hace":"CENTRO"}') $$,
  'P0001', 'El plan 9001-01-03 es «SAT Ruta Centro», que se hace en el centro del cliente: para cambiar «Dónde se hace», cambia el tipo de servicio', '27. Con tipo, «Dónde se hace» no se cambia suelto');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110005','planes','9001-01-03','{"modalidad_sat":"REMOTO"}','{"modalidad_sat":"RUTA_CENTRO"}') $$, '28. A distancia');
select is(pg_temp.donde('9001-01-03'), 'REMOTO/CENTRO', '29. no cambia «Dónde se hace»');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110006','planes','9001-01-03','{"donde_se_hace":"TALLER"}','{"donde_se_hace":"CENTRO"}') $$, '30. y se puede cambiar a mano');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110007','planes','9001-01-02','{"modalidad_sat":null}','{"modalidad_sat":"RUTA_CENTRO"}') $$, '31. Quitar el tipo');
select is(pg_temp.donde('9001-01-02'), '-/CENTRO', '32. deja «Dónde se hace» como estaba');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110008','planes','9001-01-02','{"donde_se_hace":"TALLER"}','{"donde_se_hace":"CENTRO"}') $$, '33. y sin tipo también se cambia a mano');
select lives_ok($$ select public.fn_dato_crear('00000000-0000-0000-0000-000000110009','planes',
  jsonb_build_object('id','9001-01-09','centro_id',(select id from public.centros where numero = '01'),'modalidad_sat','RUTA_CENTRO')) $$, '34. Alta de un plan solo con el tipo');
select is(pg_temp.donde('9001-01-09'), 'RUTA_CENTRO/CENTRO', '35. nace con «Dónde se hace» del tipo');
reset role;

-- Los trabajos abiertos no cambian; el siguiente toma lo del plan
create temp table k as select public.fn_trabajo_abrir('00000000-0000-0000-0000-000000110010','9001-01-04','MANTENIMIENTO','CANTIDAD',1,null,'{}') as t;
create temp table antes as select to_jsonb(t) as j from public.trabajos t where id = (select k.t from k);
set local role authenticated;
select public.fn_dato_editar('00000000-0000-0000-0000-000000110011','planes','9001-01-04','{"modalidad_sat":"RUTA_CENTRO"}','{"modalidad_sat":null}');
reset role;
select is((select to_jsonb(t) from public.trabajos t where id = (select k.t from k)), (select j from antes), '36. Poner el tipo no toca el trabajo ya abierto');

-- Alta, cambio y reintento
set local role authenticated;
select is(public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110020','{"nombre":"  SAT  Ruta Fábrica ","explicacion":" Ejemplo ficticio. ","donde_se_hace":"TALLER","movimiento":"TECNICO"}'),
  'SAT_RUTA_FABRICA', '37. El código sale del nombre');
select is(public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110020','{"nombre":"  SAT  Ruta Fábrica ","explicacion":" Ejemplo ficticio. ","donde_se_hace":"TALLER","movimiento":"TECNICO"}'),
  'SAT_RUTA_FABRICA', '38. Repetir el envío devuelve lo mismo');
select results_eq($$ select nombre, explicacion, orden::int, activo, creado_por from public.tipos_servicio where codigo like 'SAT\_RUTA%' $$,
  $$ values ('SAT Ruta Fábrica','Ejemplo ficticio.',60,true,'00000000-0000-0000-0000-00000000ae01'::uuid) $$, '39. Uno solo, limpio, al final de la lista y con su autor');
select throws_ok($$ select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110020','{"nombre":"Otra cosa","donde_se_hace":"CENTRO","movimiento":"NO_SE_MUEVE"}') $$,
  null, null, '40. La misma clave con otros datos se rechaza');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":"sat-mensajeria","donde_se_hace":"CENTRO","movimiento":"NO_SE_MUEVE"}') $$,
  'P0001', 'Ya hay un tipo de servicio que se llama «sat-mensajeria»', '41. Sin tildes, mayúsculas ni signos, es el mismo nombre');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":" - ","donde_se_hace":"CENTRO","movimiento":"NO_SE_MUEVE"}') $$,
  'P0001', 'El tipo de servicio necesita un nombre', '42. Hace falta un nombre');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":"Uno","donde_se_hace":"CENTRO","movimiento":"TECNICO"}') $$,
  'P0001', 'Si se hace en el centro del cliente o a distancia, el equipo no se mueve', '43. En el centro no se mueve');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":"Uno","donde_se_hace":"REMOTO","movimiento":"AGENCIA"}') $$,
  'P0001', 'Si se hace en el centro del cliente o a distancia, el equipo no se mueve', '44. A distancia tampoco');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":"Uno","donde_se_hace":"TALLER","movimiento":"NO_SE_MUEVE"}') $$,
  'P0001', 'Si se hace en el taller, el equipo tiene que ir y volver: di quién lo lleva', '45. En el taller, sí');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":"Uno"}') $$, 'P0001', null, '46. Hay que decir dónde se hace');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"codigo":"TALLER","orden":0}') $$, 'P0001', 'El orden tiene que ser un número entre 1 y 9999', '47. Orden válido');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"codigo":"NO_HAY","nombre":"Uno"}') $$, 'P0001', 'El tipo de servicio no existe', '48. Un código desconocido no crea nada');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"nombre":"Uno","precio":3}') $$, 'P0001', 'El tipo de servicio trae campos desconocidos', '49. Campos desconocidos, no');

-- Un tipo en uso
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"codigo":"RUTA_CENTRO","donde_se_hace":"TALLER","movimiento":"TECNICO"}') $$,
  'P0001', '«SAT Ruta Centro» lo usan 3 planes: no se puede cambiar dónde se hace ni cómo se mueve el equipo. Crea otro tipo y desactiva este', '50. En uso, sus parámetros no se cambian y dice cuántos');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"codigo":"REMOTO","donde_se_hace":"CENTRO"}') $$,
  'P0001', '«SAT Remoto» lo usa 1 plan: no se puede cambiar dónde se hace ni cómo se mueve el equipo. Crea otro tipo y desactiva este', '51. También con un solo plan');
select lives_ok($$ select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110021','{"codigo":"RUTA_CENTRO","nombre":"En casa del cliente","donde_se_hace":"CENTRO","orden":5}') $$, '52. El nombre y el orden, sí');
select results_eq($$ select codigo, nombre, orden::int, planes from public.v_tipos_servicio where codigo = 'RUTA_CENTRO' $$,
  $$ values ('RUTA_CENTRO','En casa del cliente',5,3) $$, '53. El código no cambia y sus planes siguen');
select lives_ok($$ select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110022','{"codigo":"TALLER","movimiento":"AGENCIA"}') $$, '54. Uno que nadie usa se cambia entero');

-- Desactivar
select lives_ok($$ select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110023','{"codigo":"RUTA_CENTRO","activo":false}') $$, '55. Desactivar uno en uso');
select is(pg_temp.donde('9001-01-01'), 'RUTA_CENTRO/CENTRO', '56. Los planes que lo tienen lo conservan');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000110024','planes','9001-01-01','{"notas":"Nota ficticia"}','{"notas":null}') $$, '57. y se pueden seguir cambiando');
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'planes','9001-01-05','{"modalidad_sat":"RUTA_CENTRO"}','{"modalidad_sat":null}') $$,
  'P0001', 'El tipo de servicio «En casa del cliente» está desactivado: elige otro', '58. No se pone en otros planes');
select lives_ok($$ select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110025','{"nombre":"En casa del cliente","donde_se_hace":"CENTRO","movimiento":"NO_SE_MUEVE"}') $$, '59. Su nombre queda libre');
select throws_ok($$ select public.fn_tipo_servicio_guardar(gen_random_uuid(),'{"codigo":"RUTA_CENTRO","activo":true}') $$,
  'P0001', 'Ya hay un tipo de servicio que se llama «En casa del cliente»', '60. y no se reactiva mientras haya otro igual');
select is(public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-000000110026','{"nombre":"Taller","donde_se_hace":"TALLER","movimiento":"CLIENTE"}'), 'TALLER_2', '61. Si el código está cogido, el siguiente');
select throws_ok($$ delete from public.tipos_servicio where codigo = 'RUTA_CENTRO' $$, '42501', null, '62. No se borra');
reset role;
select is((select count(*)::int from public.eventos where tipo = 'tipo_servicio_guardar' and autor = '00000000-0000-0000-0000-00000000ae01'), 6, '63. Un evento por cada cambio, con su autor');
select results_eq($$ select datos -> 'antes' ->> 'nombre', datos -> 'despues' ->> 'nombre' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000110021' $$,
  $$ values ('SAT Ruta Centro','En casa del cliente') $$, '64. con el antes y el después');

-- La carga del Excel: gana la app. El 05 ya era TALLER al ponerle un tipo de TALLER, así que no hay evento de «Dónde se hace» que lo proteja.
create function pg_temp.carga(p_donde text, p_notas text) returns jsonb language sql as $$
  select migracion.fn_cargar_excel(jsonb_build_object(
    'clientes', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'nombre', 'Cliente ficticio')),
    'centros', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'numero', '01')),
    'planes', jsonb_build_array(
      jsonb_build_object('id', '9001-01-05', 'periodicidad_meses', 12, 'donde_se_hace', p_donde, 'notas', p_notas),
      jsonb_build_object('id', '9001-01-06', 'periodicidad_meses', 12, 'donde_se_hace', p_donde, 'notas', p_notas)),
    'servicios', '[]'::jsonb)) $$;
set local role authenticated;
select public.fn_dato_editar('00000000-0000-0000-0000-000000110030','planes','9001-01-05','{"modalidad_sat":"RUTA_TALLER"}','{"modalidad_sat":null}');
reset role;
select lives_ok($$ select pg_temp.carga('TALLER', 'Primera') $$, '65. La carga con lo mismo entra');
create temp table c as select pg_temp.carga('CENTRO', 'Segunda') as j;
select is(pg_temp.donde('9001-01-05'), 'RUTA_TALLER/TALLER', '66. Si el Excel trae otro «Dónde se hace», manda el tipo');
select is(pg_temp.donde('9001-01-06'), '-/CENTRO', '67. y el resto de la carga entra: el plan sin tipo sí toma el del Excel');
select is((select notas from public.planes where id = '9001-01-05'), 'Segunda', '68. lo demás de ese plan también entra');
select is((select (j ->> 'respetados_app')::int from c), 1, '69. y se cuenta como respetado');
select is(pg_temp.carga('CENTRO', 'Segunda') -> 'planes', '{"nuevos": 0, "actualizados": 0}'::jsonb, '70. Si no trae nada más, el plan no se toca');
select * from finish();
rollback;
