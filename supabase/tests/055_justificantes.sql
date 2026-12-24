-- Encargo #320 · Justificante de recogida o entrega: firma del cliente o «Sin firma» con motivo.
-- Solo datos ficticios 9001. «Hoy» fijo: 20/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-20', true); end $$;
select plan(34);

insert into auth.users(id) values ('00000000-0000-0000-0000-00000000d001'), ('00000000-0000-0000-0000-00000000d002'),
  ('00000000-0000-0000-0000-00000000d003'), ('00000000-0000-0000-0000-00000000d004');
insert into public.usuarios(id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000d001', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-00000000d002', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-00000000d003', 'Técnico uno ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-00000000d004', 'Técnico dos ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-01', c.id, 12, 'IDENTIFICADOS' from public.centros c;
insert into public.equipos(centro_id, modelo, numero_serie)
select c.id, 'MODELO-FICTICIO', 'F-00' || g from public.centros c cross join generate_series(1, 2) g;
insert into public.trabajos(plan_id, tipo, tecnico_id) values ('9001-01-01', 'MANTENIMIENTO', '00000000-0000-0000-0000-00000000d003');
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad)
select t.id, e.id, 1 from public.trabajos t cross join public.equipos e order by e.id;

create temp table k (n text primary key, v text);
grant all on k to authenticated;
insert into k select 't', id::text from public.trabajos;
insert into k select 'f1', min(id)::text from public.trabajo_equipos;
insert into k select 'f2', max(id)::text from public.trabajo_equipos;
create function pg_temp.k(p text) returns text language sql as $$ select v from k where n = p $$;
grant execute on function pg_temp.k(text) to authenticated;
create function pg_temp.ruta(p_clave text) returns text language sql as $$ select pg_temp.k('t') || '/' || p_clave || '.png' $$;
grant execute on function pg_temp.ruta(text) to authenticated;

-- Recogida del técnico uno (clave …e001).
select public.fn_trabajo_recoger('00000000-0000-4000-8000-00000000e001', pg_temp.k('t')::bigint, date '2026-12-20',
  '00000000-0000-0000-0000-00000000d003', 'MOVIL');

-- 1. Depósito privado, solo PNG
select is((select public from storage.buckets where id = 'firmas'), false, '1. el depósito «firmas» es privado');

-- 2. Antes de que conste la recogida, no se registra (el móvil reintenta)
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e999',
  null, 2, null, 'Cliente ausente', '00000000-0000-0000-0000-00000000d003') $$, 'P0001',
  'La recogida o entrega todavía no está registrada: vuelve a intentarlo', '2. operación aún no registrada: reintentar');
-- 3-5. Firma o motivo, uno de los dos; motivo con texto
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000e001',
  null, 2, null, '   ', '00000000-0000-0000-0000-00000000d003') $$, 'P0001',
  'El justificante lleva la firma del cliente o el motivo de «Sin firma» (uno de los dos)', '3. ni firma ni motivo: no');
select throws_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-00000000e001',
  null, 2, %L, 'Cliente ausente', '00000000-0000-0000-0000-00000000d003') $$, pg_temp.ruta('00000000-0000-4000-8000-00000000f003')), 'P0001',
  'El justificante lleva la firma del cliente o el motivo de «Sin firma» (uno de los dos)', '4. firma y motivo a la vez: no');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f004', '00000000-0000-4000-8000-00000000e001',
  null, 2, null, 'no', '00000000-0000-0000-0000-00000000d003') $$, 'P0001', 'Escribe el motivo de «Sin firma»', '5. motivo demasiado corto: no');
-- 6. Firma aún no subida: reintentar
select throws_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f005', '00000000-0000-4000-8000-00000000e001',
  null, 2, %L, null, '00000000-0000-0000-0000-00000000d003') $$, pg_temp.ruta('00000000-0000-4000-8000-00000000f005')), 'P0001',
  'La firma todavía no está subida: vuelve a intentarlo', '6. firma no subida: reintentar');
-- 7. Ruta que no es de su trabajo y su clave
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f006', '00000000-0000-4000-8000-00000000e001',
  null, 2, '1/00000000-0000-4000-8000-00000000f999.png', null, '00000000-0000-0000-0000-00000000d003') $$, 'P0001',
  'La ruta de la firma no corresponde a su trabajo y su clave', '7. ruta de otra clave o trabajo: no');

-- 8-11. Con la firma subida, se registra; repetir no duplica
insert into storage.objects(bucket_id, name) values ('firmas', pg_temp.ruta('00000000-0000-4000-8000-00000000f005'));
insert into k select 'j1', public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f005', '00000000-0000-4000-8000-00000000e001',
  null, 2, pg_temp.ruta('00000000-0000-4000-8000-00000000f005'), null, '00000000-0000-0000-0000-00000000d003')::text;
select results_eq(
  format($$ select tipo, fecha, firmado, cantidad_firmada, jsonb_array_length(equipos), equipos -> 0 ->> 'numero_serie'
            from public.justificantes where id = %s $$, pg_temp.k('j1')),
  $$ values ('RECOGIDA'::text, date '2026-12-20', true, 2, 2, 'F-001'::text) $$,
  '8. recogida firmada: fecha de la recogida y los equipos del trabajo con su número de serie');
select is(public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f005', '00000000-0000-4000-8000-00000000e001',
  null, 2, pg_temp.ruta('00000000-0000-4000-8000-00000000f005'), null, '00000000-0000-0000-0000-00000000d003')::text,
  pg_temp.k('j1'), '9. repetir con la misma clave devuelve el mismo justificante');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f005', '00000000-0000-4000-8000-00000000e001',
  null, 2, null, 'Cliente ausente', '00000000-0000-0000-0000-00000000d003') $$, 'P0001', null, '10. la misma clave con otros datos: no');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f007', '00000000-0000-4000-8000-00000000e001',
  null, 2, null, 'Cliente ausente', '00000000-0000-0000-0000-00000000d003') $$, 'P0001',
  'Esta recogida o entrega ya tiene su justificante', '11. una recogida, un solo justificante');

-- Dos entregas parciales del técnico uno (…e002 con la fila 1, …e003 con la fila 2).
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = date '2026-12-15';
select public.fn_trabajo_entregar('00000000-0000-4000-8000-00000000e002', pg_temp.k('t')::bigint, date '2026-12-20',
  array[pg_temp.k('f1')::bigint], '00000000-0000-0000-0000-00000000d003', 'MOVIL');
select public.fn_trabajo_entregar('00000000-0000-4000-8000-00000000e003', pg_temp.k('t')::bigint, date '2026-12-20',
  array[pg_temp.k('f2')::bigint], '00000000-0000-0000-0000-00000000d003', 'MOVIL');

select is((select datos -> 'ids' from public.eventos where clave_operacion = '00000000-0000-4000-8000-00000000e002'),
  jsonb_build_array(pg_temp.k('f1')::bigint), '27. el evento de la entrega guarda qué filas entregó');
-- 12. Técnico de otro trabajo: no
select throws_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f008', '00000000-0000-4000-8000-00000000e002',
  array[%s]::bigint[], 1, null, 'Cliente ausente', '00000000-0000-0000-0000-00000000d004') $$, pg_temp.k('f1')), 'P0001',
  'No puedes registrar el justificante de este trabajo', '12. otro técnico: no');
-- 13. Equipos que no son los de esa entrega: no
select throws_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f009', '00000000-0000-4000-8000-00000000e002',
  array[%s]::bigint[], 1, null, 'Cliente ausente', '00000000-0000-0000-0000-00000000d003') $$, pg_temp.k('f2')), 'P0001',
  'Los equipos del justificante no coinciden con los de esa entrega', '13. entrega parcial: no vale la fila de la otra entrega');
-- 14-15. Entrega parcial sin firma, con motivo: su propio justificante y solo su fila
insert into k select 'j2', public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f010', '00000000-0000-4000-8000-00000000e002',
  array[pg_temp.k('f1')::bigint], 1, null, '  Cliente ausente  ', '00000000-0000-0000-0000-00000000d003')::text;
select results_eq(
  format($$ select tipo, firmado, ruta_storage, motivo_sin_firma, jsonb_array_length(equipos), (equipos -> 0 ->> 'id') from public.justificantes where id = %s $$, pg_temp.k('j2')),
  format($$ values ('ENTREGA'::text, false, null::text, 'Cliente ausente'::text, 1, %L::text) $$, pg_temp.k('f1')),
  '14. entrega parcial sin firma: motivo, sin firma atribuida y solo su fila');
-- 15. La oficina registra el de la segunda entrega, con firma
insert into storage.objects(bucket_id, name) values ('firmas', pg_temp.ruta('00000000-0000-4000-8000-00000000f011'));
insert into k select 'j3', public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f011', '00000000-0000-4000-8000-00000000e003',
  array[pg_temp.k('f2')::bigint], 1, pg_temp.ruta('00000000-0000-4000-8000-00000000f011'), null, '00000000-0000-0000-0000-00000000d002')::text;
select is((select count(*)::int from public.justificantes where operacion_clave in
  ('00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-00000000e003')), 2,
  '15. cada entrega parcial tiene su propio justificante');
-- 16. Solo de recogidas o entregas
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f012', '00000000-0000-4000-8000-00000000f005',
  null, 1, null, 'Cliente ausente', '00000000-0000-0000-0000-00000000d002') $$, 'P0001',
  'El justificante solo es de una recogida o de una entrega', '16. otra operación: no');
-- 17. Deja el evento
select is((select count(*)::int from public.eventos where tipo = 'justificante_registrar'), 3, '17. un evento por justificante');
-- 18. Ni recogida ni entrega cambian
select is((select count(*)::int from public.trabajo_equipos where situacion = 'ENTREGADO'), 2, '18. las entregas siguen igual');

-- ===== Lectura y permisos =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d003","role":"authenticated"}', true);
insert into k values ('t1_ve', (select count(*)::text from public.justificantes));
insert into k values ('t1_ruta', public.fn_firma_permitida(pg_temp.ruta('00000000-0000-4000-8000-00000000f005'))::text);
insert into k values ('t1_ruta_mala', public.fn_firma_permitida('trabajos/' || pg_temp.k('t') || '/x.png')::text);
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d004","role":"authenticated"}', true);
insert into k values ('t2_ve', (select count(*)::text from public.justificantes));
insert into k values ('t2_ruta', public.fn_firma_permitida(pg_temp.ruta('00000000-0000-4000-8000-00000000f005'))::text);
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}', true);
insert into k values ('of_ve', (select count(*)::text from public.justificantes));
insert into k values ('of_ruta', public.fn_firma_permitida(pg_temp.ruta('00000000-0000-4000-8000-00000000f005'))::text);
reset role;

select is(pg_temp.k('t1_ve'), '3', '19. el técnico ve los justificantes de su trabajo');
select is(pg_temp.k('t2_ve'), '0', '20. otro técnico no ve ninguno');
select is(pg_temp.k('of_ve'), '3', '21. la oficina los ve todos');
select is(pg_temp.k('t1_ruta') || '/' || pg_temp.k('t2_ruta') || '/' || pg_temp.k('of_ruta'), 'true/false/true',
  '22. la firma: la ve el técnico del trabajo y la oficina, no otro técnico');
select is(pg_temp.k('t1_ruta_mala'), 'false', '23. una ruta con otra forma no vale');
select ok(not has_table_privilege('authenticated', 'public.justificantes', 'insert')
          and not has_table_privilege('authenticated', 'public.justificantes', 'update')
          and not has_table_privilege('authenticated', 'public.justificantes', 'delete'),
  '24. nadie escribe directamente (solo fn_justificante_registrar), ni cambia ni borra');
select ok(not has_table_privilege('anon', 'public.justificantes', 'select'), '25. anónimos, nada');
select ok(not has_function_privilege('anon', 'public.fn_justificante_registrar(uuid, uuid, bigint[], integer, text, text, uuid, text, jsonb, text)', 'execute'),
  '26. anónimos no registran justificantes');

-- 28-31 (revisión de 7efbf50): lo que vio el cliente al firmar se guarda tal cual, aunque la ficha cambie antes de
-- sincronizar (recogida anotada sin cobertura; mientras, se añade otra fila al trabajo).
reset role;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-02', c.id, 12, 'IDENTIFICADOS' from public.centros c;
insert into public.trabajos(plan_id, tipo, tecnico_id) values ('9001-01-02', 'MANTENIMIENTO', '00000000-0000-0000-0000-00000000d003');
insert into k select 'tv', max(id)::text from public.trabajos;
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad)
select pg_temp.k('tv')::bigint, min(e.id), 1 from public.equipos e;
select public.fn_trabajo_recoger('00000000-0000-4000-8000-00000000e010', pg_temp.k('tv')::bigint, date '2026-12-20',
  '00000000-0000-0000-0000-00000000d003', 'MOVIL');
-- La ficha cambia antes de que llegue el justificante: aparece otra fila en el trabajo.
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad, situacion)
select pg_temp.k('tv')::bigint, max(e.id), 1, 'RECOGIDO' from public.equipos e;
insert into k select 'jv', public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f020', '00000000-0000-4000-8000-00000000e010',
  null, 1, null, 'El cliente no está', '00000000-0000-0000-0000-00000000d003', 'MOVIL',
  '[{"texto": "MODELO-FICTICIO · nº F-001", "cantidad": 1}]'::jsonb)::text;
select is((select equipos_vistos from public.justificantes where id = pg_temp.k('jv')::bigint),
  '[{"texto": "MODELO-FICTICIO · nº F-001", "cantidad": 1}]'::jsonb,
  '28. se guarda exactamente lo que vio el cliente (1 equipo), aunque la ficha haya cambiado');
-- #322 (vuelta 13/12): sin filas del móvil, las filas que movió ESA recogida (su evento), no la añadida después.
select is((select cantidad_firmada || '/' || jsonb_array_length(equipos) from public.justificantes where id = pg_temp.k('jv')::bigint), '1/1',
  '29. sin filas del móvil (anotación anterior), el registro toma las filas que movió esa recogida y no sustituye a lo que vio el cliente');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f020', '00000000-0000-4000-8000-00000000e010',
  null, 1, null, 'El cliente no está', '00000000-0000-0000-0000-00000000d003', 'MOVIL',
  '[{"texto": "Otro equipo", "cantidad": 1}]'::jsonb) $$, 'P0001', null,
  '30. la misma clave con otra lista de lo visto: no');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f021', '00000000-0000-4000-8000-00000000e010',
  null, 1, null, 'El cliente no está', '00000000-0000-0000-0000-00000000d003', 'MOVIL',
  '[{"texto": "", "cantidad": 0}]'::jsonb) $$, 'P0001', 'La lista de equipos que vio el cliente no es válida',
  '31. una lista mal formada se rechaza');

-- 32-34 (revisión de 5bfaf38): con las filas del móvil, el registro es EXACTAMENTE esa selección (identidad), aunque
-- la ficha cambie antes de sincronizar; y lo visto conserva el equipo identificado.
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-03', c.id, 12, 'IDENTIFICADOS' from public.centros c;
insert into public.trabajos(plan_id, tipo, tecnico_id) values ('9001-01-03', 'MANTENIMIENTO', '00000000-0000-0000-0000-00000000d003');
insert into k select 'tw', max(id)::text from public.trabajos;
alter table public.trabajo_equipos disable trigger trabajo_equipos_guarda_custodia;   -- 2A: datos heredados (el mismo equipo en dos trabajos), de antes de la guarda
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad)
select pg_temp.k('tw')::bigint, min(e.id), 1 from public.equipos e;
insert into k select 'fw', max(id)::text from public.trabajo_equipos;
insert into k select 'ew', min(id)::text from public.equipos;
select public.fn_trabajo_recoger('00000000-0000-4000-8000-00000000e020', pg_temp.k('tw')::bigint, date '2026-12-20',
  '00000000-0000-0000-0000-00000000d003', 'MOVIL');
-- Antes de sincronizar: se anula la fila enseñada y aparece otra distinta con la misma cantidad (sustitución).
update public.trabajo_equipos set anulado = true where id = pg_temp.k('fw')::bigint;
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad, situacion)
select pg_temp.k('tw')::bigint, max(e.id), 1, 'RECOGIDO' from public.equipos e;
alter table public.trabajo_equipos enable trigger trabajo_equipos_guarda_custodia;
insert into k select 'jw', public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f030', '00000000-0000-4000-8000-00000000e020',
  array[pg_temp.k('fw')::bigint], 1, null, 'El cliente no está', '00000000-0000-0000-0000-00000000d003', 'MOVIL',
  jsonb_build_array(jsonb_build_object('texto', 'MODELO-FICTICIO · nº F-001', 'cantidad', 1, 'equipo_id', pg_temp.k('ew')::bigint)))::text;
select is((select (equipos -> 0 ->> 'id') || '/' || jsonb_array_length(equipos) from public.justificantes where id = pg_temp.k('jw')::bigint),
  pg_temp.k('fw') || '/1', '32. el registro es exactamente la fila enseñada, no la que la sustituyó después');
select is((select (equipos_vistos -> 0 ->> 'equipo_id') from public.justificantes where id = pg_temp.k('jw')::bigint), pg_temp.k('ew'),
  '33. lo que vio el cliente conserva el equipo identificado (identidad comprobable)');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000f031', '00000000-0000-4000-8000-00000000e020',
  null, 1, null, 'El cliente no está', '00000000-0000-0000-0000-00000000d003', 'MOVIL',
  '[{"texto": "Equipo", "cantidad": 1, "equipo_id": "x"}]'::jsonb) $$, 'P0001', 'La lista de equipos que vio el cliente no es válida',
  '34. un equipo_id que no es un número se rechaza');

select * from finish();
rollback;
