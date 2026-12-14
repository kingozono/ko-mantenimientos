-- #322 · P1 de R13 sobre 38136e1: ENCARGO solo con la cláusula de renovación aceptada, idéntica e identificada.
-- Recuperar una recogida de mantenimiento con el texto general («no es la aceptación de un presupuesto») acredita
-- solo TRASLADO, conserva el texto exacto y el reintento no duplica. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-20', true); end $$;
select plan(10);

insert into auth.users(id) values ('00000000-0000-0000-0000-000000068a01');
insert into public.usuarios(id, nombre, rol) values ('00000000-0000-0000-0000-000000068a01', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '68' from public.clientes;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-68-0' || i, c.id, 12, 'CANTIDAD', 1 from public.centros c cross join generate_series(1, 4) i;
insert into public.trabajos(plan_id, tipo, tecnico_id)
select '9001-68-0' || i, 'MANTENIMIENTO', '00000000-0000-0000-0000-000000068a01' from generate_series(1, 4) i;
create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
insert into k select 't' || right(plan_id, 1), id from public.trabajos;
insert into public.trabajo_equipos(trabajo_id, cantidad) select v, 1 from k;
insert into k select 'f' || right(t.plan_id, 1), te.id from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id;
create function pg_temp.k(p text) returns bigint language sql as $$ select v from k where n = p $$;
create function pg_temp.c(i int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000068f0' || i)::uuid $$;
create function pg_temp.e(i int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000068e0' || i)::uuid $$;
create function pg_temp.ruta(i int) returns text language sql as $$ select pg_temp.k('t' || i) || '/' || pg_temp.c(i) || '.png' $$;
create function pg_temp.j(i int) returns public.justificantes language sql as $$ select * from public.justificantes where clave_operacion = pg_temp.c(i) $$;
create temp table t (n text primary key, v text);
grant all on t to authenticated;
insert into t values
  ('general', 'La firma acredita esta recogida de estos equipos; no es la aceptación de un presupuesto.'),
  ('clausula', 'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.');
insert into storage.objects(bucket_id, name) select 'firmas', pg_temp.ruta(i) from generate_series(1, 3) i;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000068a01","role":"authenticated"}', true);
set local role authenticated;
select public.fn_movil_enviar(pg_temp.e(i), 'trabajo_recoger',
  jsonb_build_object('trabajo_id', pg_temp.k('t' || i), 'fecha', '2026-12-13',
                     'filas', jsonb_build_array(jsonb_build_object('fila', pg_temp.k('f' || i), 'cantidad', 1))),
  now(), '00000000-0000-0000-0000-000000068a01') from generate_series(1, 4) i;
-- 1: recuperación de un pendiente antiguo: firmado con el TEXTO GENERAL (mantenimiento).
select public.fn_justificante_registrar(pg_temp.c(1), pg_temp.e(1), array[pg_temp.k('f1')], 1, pg_temp.ruta(1), null, null, 'MOVIL',
  null, (select v from t where n = 'general'));
-- 2: firmado con la cláusula de renovación exacta.
select public.fn_justificante_registrar(pg_temp.c(2), pg_temp.e(2), array[pg_temp.k('f2')], 1, pg_temp.ruta(2), null, null, 'MOVIL',
  null, (select v from t where n = 'clausula'));
-- 3: firmado con un texto parecido a la cláusula pero no idéntico.
select public.fn_justificante_registrar(pg_temp.c(3), pg_temp.e(3), array[pg_temp.k('f3')], 1, pg_temp.ruta(3), null, null, 'MOVIL',
  null, (select v from t where n = 'clausula') || ' Texto añadido.');
-- 4: «Sin firma» con la cláusula a la vista.
select public.fn_justificante_registrar(pg_temp.c(4), pg_temp.e(4), array[pg_temp.k('f4')], 1, null, 'El cliente no está', null, 'MOVIL',
  null, (select v from t where n = 'clausula'));
-- Reintento de la recuperación (misma clave y mismos datos).
create temp table r as select public.fn_justificante_registrar(pg_temp.c(1), pg_temp.e(1), array[pg_temp.k('f1')], 1, pg_temp.ruta(1), null,
  null, 'MOVIL', null, (select v from t where n = 'general')) as id;
reset role;

select is((pg_temp.j(1)).acredita, array['TRASLADO'], '1. recuperación con texto general: solo TRASLADO (nunca ENCARGO)');
select is((pg_temp.j(1)).texto_aceptado, (select v from t where n = 'general'), '2. conserva el texto general exacto');
select is((select id from r), (pg_temp.j(1)).id, '3. el reintento devuelve el mismo justificante');
select is((select count(*)::int from public.justificantes where operacion_clave = pg_temp.e(1)), 1, '4. y no lo duplica');
select is((select acredita from public.justificantes where id = (select id from r)), array['TRASLADO'], '5. tras el reintento sigue solo TRASLADO');
select is((pg_temp.j(2)).acredita, array['TRASLADO', 'ENCARGO'], '6. cláusula de renovación exacta firmada: TRASLADO y ENCARGO');
select is((pg_temp.j(3)).acredita, array['TRASLADO'], '7. texto no idéntico a la cláusula: solo TRASLADO');
select is((pg_temp.j(3)).texto_aceptado, (select v from t where n = 'clausula') || ' Texto añadido.', '8. y se guarda tal cual');
select is((pg_temp.j(4)).acredita, '{}'::text[], '9. «Sin firma» con la cláusula: no acredita nada');
select is((pg_temp.j(4)).motivo_sin_firma, 'El cliente no está', '10. y conserva el motivo');

select * from finish();
rollback;
