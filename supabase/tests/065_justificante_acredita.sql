-- #322 (turno de Dot, 14/12): qué acredita cada acto de firma y la unidad real de cada línea entregada.
-- Recogida: TRASLADO y, solo en un mantenimiento con el texto aprobado aceptado, ENCARGO. Entrega: DEVOLUCION y, por línea,
-- MISMO equipo recogido, EQUIVALENTE revisado (con el que se recogió) o SIN_CONSTANCIA. Solo la FIRMA acredita: un
-- justificante «Sin firma» deja constancia y motivo, sin acreditar nada. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-20', true); end $$;
select plan(16);

insert into auth.users(id) values ('00000000-0000-0000-0000-000000065a01');
insert into public.usuarios(id, nombre, rol) values ('00000000-0000-0000-0000-000000065a01', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '65' from public.clientes;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-65-01', c.id, 12, 'IDENTIFICADOS' from public.centros c;
insert into public.equipos(centro_id, modelo, numero_serie)
select c.id, 'MODELO-FICTICIO', 'F-65-' || g from public.centros c cross join generate_series(1, 6) g;
insert into public.trabajos(plan_id, tipo, tecnico_id) values
  ('9001-65-01', 'MANTENIMIENTO', '00000000-0000-0000-0000-000000065a01'),
  ('9001-65-01', 'REPARACION', '00000000-0000-0000-0000-000000065a01');
create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
insert into k select 'tm', id from public.trabajos where tipo = 'MANTENIMIENTO';
insert into k select 'tr', id from public.trabajos where tipo = 'REPARACION';
insert into k select 'e' || g, id from (select id, row_number() over (order by id) g from public.equipos) x;
-- Mantenimiento: tres equipos identificados y una unidad sin identificar.
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad)
select (select v from k where n='tm'), (select v from k where n='e' || g), 1 from generate_series(1, 3) g;
insert into public.trabajo_equipos(trabajo_id, cantidad) select v, 1 from k where n = 'tm';
insert into k select 'f' || row_number() over (order by id), id from public.trabajo_equipos where trabajo_id = (select v from k where n='tm');
-- Reparación: una unidad sin identificar.
insert into public.trabajo_equipos(trabajo_id, cantidad) select v, 1 from k where n = 'tr';
insert into k select 'fr', id from public.trabajo_equipos where trabajo_id = (select v from k where n='tr');
create function pg_temp.k(p text) returns bigint language sql as $$ select v from k where n = p $$;

-- Firmas ya subidas al depósito (como las sube el móvil antes de registrar el justificante).
insert into storage.objects(bucket_id, name)
select 'firmas', pg_temp.k(t) || '/' || c || '.png' from (values ('tm','00000000-0000-4000-8000-000000065f01'),
  ('tr','00000000-0000-4000-8000-000000065f02'), ('tm','00000000-0000-4000-8000-000000065f04')) x(t, c);
create function pg_temp.ruta(t text, c text) returns text language sql as $$ select pg_temp.k(t) || '/' || c || '.png' $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000065a01","role":"authenticated"}', true);
set local role authenticated;
-- Recogida del mantenimiento (4 filas) con el texto aprobado; recogida de la reparación con un texto; y una
-- recogida de mantenimiento de la que solo se guarda «Sin firma» sin texto.
select public.fn_movil_enviar('00000000-0000-4000-8000-000000065e01', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', pg_temp.k('tm'), 'fecha', '2026-12-13', 'filas', jsonb_build_array(
    jsonb_build_object('fila', pg_temp.k('f1'), 'cantidad', 1), jsonb_build_object('fila', pg_temp.k('f2'), 'cantidad', 1),
    jsonb_build_object('fila', pg_temp.k('f3'), 'cantidad', 1), jsonb_build_object('fila', pg_temp.k('f4'), 'cantidad', 1))),
  now(), '00000000-0000-0000-0000-000000065a01');
select public.fn_movil_enviar('00000000-0000-4000-8000-000000065e02', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', pg_temp.k('tr'), 'fecha', '2026-12-13', 'filas', jsonb_build_array(
    jsonb_build_object('fila', pg_temp.k('fr'), 'cantidad', 1))),
  now(), '00000000-0000-0000-0000-000000065a01');
insert into k values ('jm', public.fn_justificante_registrar('00000000-0000-4000-8000-000000065f01', '00000000-0000-4000-8000-000000065e01',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3'), pg_temp.k('f4')], 4,
  pg_temp.ruta('tm', '00000000-0000-4000-8000-000000065f01'), null, null, 'MOVIL', null,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.'));
insert into k values ('jr', public.fn_justificante_registrar('00000000-0000-4000-8000-000000065f02', '00000000-0000-4000-8000-000000065e02',
  array[pg_temp.k('fr')], 1, pg_temp.ruta('tr', '00000000-0000-4000-8000-000000065f02'), null, null, 'MOVIL', null, 'Un texto cualquiera'));
reset role;

select is((select acredita from public.justificantes where id = pg_temp.k('jm')), array['TRASLADO', 'ENCARGO'],
  '1. recogida de mantenimiento con el texto aceptado: traslado y encargo');
select is((select acredita from public.justificantes where id = pg_temp.k('jr')), array['TRASLADO'],
  '2. recogida de reparación: solo traslado (no hay encargo de renovación)');
select is((select texto_aceptado from public.justificantes where id = pg_temp.k('jr')), 'Un texto cualquiera',
  '3. el texto se guarda tal cual, sin deducir de él otro concepto');

-- Una segunda recogida de mantenimiento sin texto (anotación anterior) acredita solo el traslado.
insert into public.trabajo_equipos(trabajo_id, cantidad) select v, 1 from k where n = 'tm';
insert into k select 'f5', max(id) from public.trabajo_equipos where trabajo_id = (select v from k where n='tm');
set local role authenticated;
select public.fn_movil_enviar('00000000-0000-4000-8000-000000065e03', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', pg_temp.k('tm'), 'fecha', '2026-12-14', 'filas', jsonb_build_array(
    jsonb_build_object('fila', pg_temp.k('f5'), 'cantidad', 1))),
  now(), '00000000-0000-0000-0000-000000065a01');
insert into k values ('js', public.fn_justificante_registrar('00000000-0000-4000-8000-000000065f03', '00000000-0000-4000-8000-000000065e03',
  array[pg_temp.k('f5')], 1, null, 'El cliente no está', null, 'MOVIL', null, null));
reset role;
select is((select acredita from public.justificantes where id = pg_temp.k('js')), '{}'::text[],
  '4. «Sin firma»: no acredita consentimiento ni encargo');
select is((select motivo_sin_firma || ' · ' || jsonb_array_length(equipos) from public.justificantes where id = pg_temp.k('js')),
  'El cliente no está · 1', '4b. pero deja constancia del movimiento (su equipo) y conserva el motivo');

-- En el taller: la fila 2 se entrega con otro equipo revisado (e4); la fila 3 tuvo un intercambio (sale e6, retirado e3);
-- la fila 4 se identificó después de recogerla (e5): no consta qué unidad se recogió.
update public.trabajo_equipos set equipo_id = pg_temp.k('e4') where id = pg_temp.k('f2');
update public.trabajo_equipos set equipo_id = pg_temp.k('e6'), retirado_equipo_id = pg_temp.k('e3') where id = pg_temp.k('f3');
update public.trabajo_equipos set equipo_id = pg_temp.k('e5') where id = pg_temp.k('f4');
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = date '2026-12-15'
 where id in (pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3'), pg_temp.k('f4'));
select public.fn_trabajo_entregar('00000000-0000-4000-8000-000000065e04', pg_temp.k('tm'), date '2026-12-20',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3'), pg_temp.k('f4')], '00000000-0000-0000-0000-000000065a01', 'MOVIL');
insert into k values ('je', public.fn_justificante_registrar('00000000-0000-4000-8000-000000065f04', '00000000-0000-4000-8000-000000065e04',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3'), pg_temp.k('f4')], 4,
  pg_temp.ruta('tm', '00000000-0000-4000-8000-000000065f04'), null,
  '00000000-0000-0000-0000-000000065a01', 'MOVIL', null, null));
create temp view lin as
  select (x ->> 'id')::bigint as fila, x ->> 'entrega' as entrega, (x ->> 'recogido_equipo_id')::bigint as recogido,
         (x ->> 'equipo_id')::bigint as equipo, x ->> 'numero_serie' as serie
    from public.justificantes j, jsonb_array_elements(j.equipos) x where j.id = pg_temp.k('je');

select is((select acredita from public.justificantes where id = pg_temp.k('je')), array['DEVOLUCION'],
  '5. entrega: acredita la devolución');
select is((select entrega from lin where fila = pg_temp.k('f1')), 'MISMO', '6. fila 1: el mismo equipo que se recogió');
select is((select recogido from lin where fila = pg_temp.k('f1')), null::bigint, '7. sin «recogido» aparte cuando es el mismo');
select is((select entrega from lin where fila = pg_temp.k('f2')), 'EQUIVALENTE', '8. fila 2: equivalente revisado');
select is((select recogido from lin where fila = pg_temp.k('f2')), pg_temp.k('e2'), '9. con el equipo que se recogió');
select is((select serie from lin where fila = pg_temp.k('f2')), 'F-65-4', '10. y la unidad real que se entrega (serie)');
select is((select entrega || ':' || recogido from lin where fila = pg_temp.k('f3')), 'EQUIVALENTE:' || pg_temp.k('e3'),
  '11. fila 3 (intercambio): equivalente, con el retirado');
select is((select entrega from lin where fila = pg_temp.k('f4')), 'SIN_CONSTANCIA',
  '12. fila 4: identificada después de recogerla; no se afirma que sea la misma');
-- Reintento idéntico: el mismo justificante, sin duplicar ni recalcular.
select is(public.fn_justificante_registrar('00000000-0000-4000-8000-000000065f04', '00000000-0000-4000-8000-000000065e04',
  array[pg_temp.k('f1'), pg_temp.k('f2'), pg_temp.k('f3'), pg_temp.k('f4')], 4,
  pg_temp.ruta('tm', '00000000-0000-4000-8000-000000065f04'), null,
  '00000000-0000-0000-0000-000000065a01', 'MOVIL', null, null), pg_temp.k('je'), '13. reintento: el mismo justificante');
select is((select count(*)::int from public.justificantes), 4, '14. un justificante por operación');
select is((select detalle_equipos from public.justificantes where id = pg_temp.k('je')), 'OPERACION',
  '15. los equipos son los de esa operación');
select * from finish();
rollback;
