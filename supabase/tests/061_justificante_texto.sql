-- #322 (Adenda 01): el justificante guarda el texto exacto que aceptó el cliente y lo que movió la recogida;
-- el móvil puede preguntar si el servidor admite la firma. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
insert into auth.users(id) values ('00000000-0000-0000-0000-000000061a01');
insert into public.usuarios(id, nombre, rol) values ('00000000-0000-0000-0000-000000061a01', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-01', c.id, 12, 'CANTIDAD', 2 from public.centros c;
insert into public.trabajos(plan_id, tipo) values ('9001-01-01', 'MANTENIMIENTO');
insert into public.trabajo_equipos(trabajo_id, cantidad) select id, 2 from public.trabajos;
create temp table k (n text primary key, v bigint);
insert into k select 't', id from public.trabajos;
insert into k select 'f', id from public.trabajo_equipos;
grant all on k to authenticated;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000061a01","role":"authenticated"}', true);
set local role authenticated;
select is(public.fn_capacidad_justificantes(), true, '1. el servidor dice que admite la firma');
select public.fn_movil_enviar('00000000-0000-4000-8000-000000061e01', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', (select v from k where n='t'), 'fecha', '2026-12-13',
    'filas', jsonb_build_array(jsonb_build_object('fila', (select v from k where n='f'), 'cantidad', 2))),
  now(), '00000000-0000-0000-0000-000000061a01');
insert into k values ('j', public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f01', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f')], 2, null, 'El cliente no está', null, 'MOVIL',
  '[{"texto":"Sin identificar","cantidad":2}]'::jsonb,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.'));
reset role;
select is((select texto_aceptado from public.justificantes where id = (select v from k where n='j')),
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.',
  '2. guarda el texto exacto que se enseñó');
select is((select jsonb_array_length(equipos_movidos) from public.justificantes where id = (select v from k where n='j')), 1,
  '3. y lo que movió de verdad la recogida, para cruzarlo con lo firmado');
select is((select (equipos_movidos -> 0 ->> 'cantidad')::int from public.justificantes where id = (select v from k where n='j')), 2,
  '4. con su cantidad');
set local role authenticated;
select is(public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f01', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f')], 2, null, 'El cliente no está', null, 'MOVIL',
  '[{"texto":"Sin identificar","cantidad":2}]'::jsonb,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.'),
  (select v from k where n='j'), '5. reintento idéntico: el mismo justificante');
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f01', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f')], 2, null, 'El cliente no está', null, 'MOVIL',
  '[{"texto":"Sin identificar","cantidad":2}]'::jsonb, 'Otro texto') $$,
  '%ya se usó con otros datos%', '6. la misma clave con otro texto se rechaza');
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f02', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f')], 2, null, 'El cliente no está', null, 'MOVIL', null, repeat('x', 2001)) $$,
  '%demasiado largo%', '7. un texto desmesurado no se guarda');
reset role;
select is((select count(*)::int from public.justificantes), 1, '8. un solo justificante');

-- #322 (vuelta autorizada 13/12 14:54): las unidades de ESA operación y sin duplicar al reintentar.
-- Después de la primera recogida se añade al trabajo otra unidad, que se recoge en una segunda recogida (#362).
insert into public.trabajo_equipos(trabajo_id, cantidad) select id, 1 from public.trabajos;
insert into k select 'g', max(id) from public.trabajo_equipos;
set local role authenticated;
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f01', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f')], 1, null, 'El cliente no está', null, 'MOVIL',
  '[{"texto":"Sin identificar","cantidad":2}]'::jsonb,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.') $$,
  '%ya se usó con otros datos%', '9. la misma clave con otras unidades se rechaza');
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f01', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f'), (select v from k where n='g')], 2, null, 'El cliente no está', null, 'MOVIL',
  '[{"texto":"Sin identificar","cantidad":2}]'::jsonb,
  'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.') $$,
  '%ya se usó con otros datos%', '10. la misma clave con otras filas se rechaza');
select throws_like($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f03', '00000000-0000-4000-8000-000000061e01',
  array[(select v from k where n='f')], 2, null, 'El cliente no está', null, 'MOVIL', null, null) $$,
  '%ya tiene su justificante%', '11. otra clave para la misma recogida no crea un segundo justificante');
-- Segunda recogida (la unidad que quedó en el cliente) y su justificante sin filas del móvil (anotación anterior).
select public.fn_movil_enviar('00000000-0000-4000-8000-000000061e02', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', (select v from k where n='t'), 'fecha', '2026-12-13',
    'filas', jsonb_build_array(jsonb_build_object('fila', (select v from k where n='g'), 'cantidad', 1))),
  now(), '00000000-0000-0000-0000-000000061a01');
insert into k values ('j2', public.fn_justificante_registrar('00000000-0000-4000-8000-000000061f04', '00000000-0000-4000-8000-000000061e02',
  null, 1, null, 'El cliente no está', null, 'MOVIL', null, null));
reset role;
select is((select string_agg((x ->> 'id') || ':' || (x ->> 'cantidad'), ' ') from public.justificantes j, jsonb_array_elements(j.equipos) x
            where j.id = (select v from k where n='j2')), (select v from k where n='g') || ':1',
  '12. sin filas del móvil, la segunda recogida lleva solo la unidad que movió ella (no la de la primera)');
select is((select (equipos_movidos -> 0 ->> 'fila')::bigint from public.justificantes where id = (select v from k where n='j2')),
  (select v from k where n='g'), '13. y lo que movió esa recogida');
select is((select count(*)::int from public.justificantes), 2, '14. un justificante por operación, ninguno duplicado');
select * from finish();
rollback;
