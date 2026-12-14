-- #322 · Casos sintéticos de QA-01 (14/12): firma, sin firma, recuperación del texto, entrega parcial y equipo sin
-- identificar; y la diferencia entre lo movido y el plan (lista vacía frente a recogida antigua sin detalle).
-- Solo datos ficticios 9001. «Hoy» fijo: 20/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-20', true); end $$;
select plan(19);

insert into auth.users(id) values ('00000000-0000-0000-0000-000000067a01');
insert into public.usuarios(id, nombre, rol) values ('00000000-0000-0000-0000-000000067a01', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '67' from public.clientes;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-67-0' || i, c.id, 12, 'IDENTIFICADOS' from public.centros c cross join generate_series(1, 2) i;
insert into public.equipos(centro_id, modelo, numero_serie)
select c.id, 'MODELO-FICTICIO', 'F-67-' || g from public.centros c cross join generate_series(1, 2) g;
insert into public.trabajos(plan_id, tipo, tecnico_id) values
  ('9001-67-01', 'MANTENIMIENTO', '00000000-0000-0000-0000-000000067a01'),
  ('9001-67-02', 'MANTENIMIENTO', '00000000-0000-0000-0000-000000067a01');
create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
insert into k select 't1', id from public.trabajos where plan_id = '9001-67-01';
insert into k select 't2', id from public.trabajos where plan_id = '9001-67-02';
-- Trabajo 1: dos equipos identificados y una unidad sin identificar (el plan prevé 3).
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad)
select (select v from k where n = 't1'), id, 1 from public.equipos order by id;
insert into public.trabajo_equipos(trabajo_id, cantidad) select v, 1 from k where n = 't1';
insert into k select 'f' || row_number() over (order by id), id from public.trabajo_equipos;
-- Trabajo 2: dos unidades sin identificar (para la recogida antigua y la lista vacía).
insert into public.trabajo_equipos(trabajo_id, cantidad) select v, 2 from k where n = 't2';
insert into k select 'g1', id from public.trabajo_equipos where trabajo_id = (select v from k where n = 't2');
create function pg_temp.k(p text) returns bigint language sql as $$ select v from k where n = p $$;
create function pg_temp.j(c text) returns public.justificantes language sql as $$
  select * from public.justificantes where clave_operacion = ('00000000-0000-4000-8000-000000067f' || c)::uuid $$;
insert into storage.objects(bucket_id, name)
select 'firmas', pg_temp.k('t1') || '/00000000-0000-4000-8000-000000067f01.png';

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000067a01","role":"authenticated"}', true);
set local role authenticated;
-- Recogida del trabajo 1 (dos identificados y uno sin identificar) y del trabajo 2 (dos unidades sin identificar).
select public.fn_movil_enviar('00000000-0000-4000-8000-000000067e01', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', pg_temp.k('t1'), 'fecha', '2026-12-13', 'filas', jsonb_build_array(
    jsonb_build_object('fila', pg_temp.k('f1'), 'cantidad', 1), jsonb_build_object('fila', pg_temp.k('f2'), 'cantidad', 1),
    jsonb_build_object('fila', pg_temp.k('f3'), 'cantidad', 1))),
  now(), '00000000-0000-0000-0000-000000067a01');
select public.fn_movil_enviar('00000000-0000-4000-8000-000000067e02', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', pg_temp.k('t2'), 'fecha', '2026-12-13', 'filas', jsonb_build_array(
    jsonb_build_object('fila', pg_temp.k('g1'), 'cantidad', 2))),
  now(), '00000000-0000-0000-0000-000000067a01');

-- ===== 1. Con firma =====
select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f01', '00000000-0000-4000-8000-000000067e01',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3')], 3, pg_temp.k('t1') || '/00000000-0000-4000-8000-000000067f01.png', null, null, 'MOVIL',
  '[{"texto":"MODELO-FICTICIO · nº F-67-1","cantidad":1},{"texto":"MODELO-FICTICIO · nº F-67-2","cantidad":1},{"texto":"Sin identificar","cantidad":1}]'::jsonb,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.');
-- ===== 2. Sin firma (y 5. equipo sin identificar) =====
select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f02', '00000000-0000-4000-8000-000000067e02',
  array[pg_temp.k('g1')], 2, null, 'El cliente no está', null, 'MOVIL', '[{"texto":"Sin identificar","cantidad":2}]'::jsonb, null);
reset role;
select is((pg_temp.j('01')).firmado, true, '1a. con firma: firmado');
select is((pg_temp.j('01')).acredita, array['TRASLADO', 'ENCARGO'], '1b. acredita traslado y encargo (mantenimiento con la cláusula de renovación)');
select is(jsonb_array_length((pg_temp.j('01')).equipos), 3, '1c. con las tres unidades de ESA recogida');
select is((pg_temp.j('02')).firmado, false, '2a. sin firma: no se atribuye firma');
select is((pg_temp.j('02')).motivo_sin_firma, 'El cliente no está', '2b. conserva el motivo');
select is((pg_temp.j('02')).acredita, '{}'::text[], '2c. no acredita consentimiento ni encargo');
select is(jsonb_array_length((pg_temp.j('02')).equipos_movidos), 1, '2d. pero deja constancia de lo que se movió');
select is(((pg_temp.j('02')).equipos -> 0 ->> 'equipo_id'), null, '5a. equipo sin identificar: sin equipo_id');
select is(((pg_temp.j('02')).equipos_vistos -> 0 ->> 'texto'), 'Sin identificar', '5b. y el cliente vio «Sin identificar»');

-- ===== 3. Recuperación del texto: el justificante pendiente se recupera con el MISMO texto que vio el cliente =====
set local role authenticated;
select is(public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f01', '00000000-0000-4000-8000-000000067e01',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3')], 3, pg_temp.k('t1') || '/00000000-0000-4000-8000-000000067f01.png', null, null, 'MOVIL',
  '[{"texto":"MODELO-FICTICIO · nº F-67-1","cantidad":1},{"texto":"MODELO-FICTICIO · nº F-67-2","cantidad":1},{"texto":"Sin identificar","cantidad":1}]'::jsonb,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.'), (pg_temp.j('01')).id, '3a. reenviado con el mismo texto: el mismo justificante');
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f01', '00000000-0000-4000-8000-000000067e01',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3')], 3, pg_temp.k('t1') || '/00000000-0000-4000-8000-000000067f01.png', null, null, 'MOVIL',
  '[{"texto":"MODELO-FICTICIO · nº F-67-1","cantidad":1},{"texto":"MODELO-FICTICIO · nº F-67-2","cantidad":1},{"texto":"Sin identificar","cantidad":1}]'::jsonb,
  'Otro texto distinto') $$, '%ya se usó con otros datos%', '3b. con otro texto no se cambia lo que aceptó');
reset role;
select is((pg_temp.j('01')).texto_aceptado, 'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.', '3c. se conserva el texto que vio el cliente');

-- ===== 4. Entrega parcial: dos entregas, cada una con su justificante y solo sus filas =====
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = date '2026-12-15'
 where id in (pg_temp.k('f1'), pg_temp.k('f2'));
select public.fn_trabajo_entregar('00000000-0000-4000-8000-000000067e03', pg_temp.k('t1'), date '2026-12-20',
  array[pg_temp.k('f1')], '00000000-0000-0000-0000-000000067a01', 'MOVIL');
select public.fn_trabajo_entregar('00000000-0000-4000-8000-000000067e04', pg_temp.k('t1'), date '2026-12-20',
  array[pg_temp.k('f2')], '00000000-0000-0000-0000-000000067a01', 'MOVIL');
select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f03', '00000000-0000-4000-8000-000000067e03',
  array[pg_temp.k('f1')], 1, null, 'El cliente no está', '00000000-0000-0000-0000-000000067a01', 'MOVIL', null, null);
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f04', '00000000-0000-4000-8000-000000067e04',
  array[pg_temp.k('f1')], 1, null, 'El cliente no está', '00000000-0000-0000-0000-000000067a01', 'MOVIL', null, null) $$,
  '%no coinciden con los de esa entrega%', '4a. la segunda entrega no puede acreditar la fila de la primera');
select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f04', '00000000-0000-4000-8000-000000067e04',
  array[pg_temp.k('f2')], 1, null, 'El cliente no está', '00000000-0000-0000-0000-000000067a01', 'MOVIL', null, null);
select is(((pg_temp.j('03')).equipos -> 0 ->> 'id')::bigint, pg_temp.k('f1'), '4b. primera entrega: su fila');
select is(((pg_temp.j('04')).equipos -> 0 ->> 'id')::bigint, pg_temp.k('f2'), '4c. segunda entrega: la suya');
select is(((pg_temp.j('03')).equipos -> 0 ->> 'entrega'), 'MISMO', '4d. es el mismo equipo que se recogió');

-- ===== Lo movido frente al plan: lista vacía frente a recogida antigua sin detalle =====
-- Recogida antigua (evento sin «equipos»): no se sabe qué movió.
insert into public.eventos(clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
values ('00000000-0000-4000-8000-000000067e05', 'trabajo_recoger', 'trabajos', pg_temp.k('t2')::text,
        '{"fecha":"2026-12-10","filas":2}', 'MOVIL', '00000000-0000-0000-0000-000000067a01'),
-- Recogida con detalle pero sin filas (lista vacía conocida).
       ('00000000-0000-4000-8000-000000067e06', 'trabajo_recoger', 'trabajos', pg_temp.k('t2')::text,
        '{"fecha":"2026-12-11","filas":0,"equipos":[]}', 'MOVIL', '00000000-0000-0000-0000-000000067a01');
select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f05', '00000000-0000-4000-8000-000000067e05',
  null, 2, null, 'El cliente no está', '00000000-0000-0000-0000-000000067a01', 'MOVIL', null, null);
select public.fn_justificante_registrar('00000000-0000-4000-8000-000000067f06', '00000000-0000-4000-8000-000000067e06',
  null, 2, null, 'El cliente no está', '00000000-0000-0000-0000-000000067a01', 'MOVIL', null, null);
select is((pg_temp.j('05')).detalle_equipos || ' · ' || jsonb_array_length((pg_temp.j('05')).equipos), 'SIN_DETALLE · 0',
  '6a. recogida antigua: SIN_DETALLE y no se atribuyen los equipos del plan');
select is((pg_temp.j('05')).equipos_movidos, null::jsonb, '6b. y no consta lo movido (null)');
select is((pg_temp.j('06')).detalle_equipos || ' · ' || (pg_temp.j('06')).equipos_movidos::text, 'OPERACION · []',
  '6c. lista vacía conocida: OPERACION y []');
select * from finish();
rollback;
