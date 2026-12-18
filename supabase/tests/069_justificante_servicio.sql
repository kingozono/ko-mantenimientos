-- F-17 · Justificante firmado del mantenimiento hecho en el centro.
-- El caso que lo motivó: un mantenimiento en centro se registró como realizado y no hubo forma de firmarlo,
-- porque el tipo de justificante solo admitía RECOGIDA y ENTREGA. Solo datos ficticios 9001. «Hoy» fijo: 20/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-20', true); end $$;
select plan(14);

insert into auth.users(id) values ('00000000-0000-0000-0000-00000000e101'), ('00000000-0000-0000-0000-00000000e102');
insert into public.usuarios(id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000e101', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-00000000e102', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '01' from public.clientes;

-- Un plan que se atiende en el CENTRO y otro de TALLER, para distinguirlos.
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, donde_se_hace)
select '9001-01-01', c.id, 12, 'IDENTIFICADOS', 'CENTRO' from public.centros c;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, donde_se_hace)
select '9001-01-02', c.id, 12, 'IDENTIFICADOS', 'TALLER' from public.centros c;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, donde_se_hace)
select '9001-01-03', c.id, 12, 'IDENTIFICADOS', 'CENTRO' from public.centros c;

insert into public.equipos(centro_id, modelo, numero_serie)
select c.id, 'MODELO-FICTICIO', 'F-10' || g from public.centros c cross join generate_series(1, 2) g;

insert into public.trabajos(plan_id, tipo, donde_se_hace, tecnico_id)
values ('9001-01-01', 'MANTENIMIENTO', 'CENTRO', '00000000-0000-0000-0000-00000000e102'),
       ('9001-01-02', 'MANTENIMIENTO', 'TALLER', '00000000-0000-0000-0000-00000000e102');

-- El trabajo del centro lleva los dos equipos; el de taller, ninguno (no hace falta para lo que se prueba).
insert into public.trabajo_equipos(trabajo_id, equipo_id, cantidad)
select t.id, e.id, 1 from public.trabajos t cross join public.equipos e
where t.plan_id = '9001-01-01' order by e.id;

-- Su alcance, como lo deja `fn_trabajo_abrir` en la app. Sin esto `alcance_vigente` es null y
-- `fn_trabajo_registrar_resultado` aborta pidiendo que se diga si está completo, con lo que no se
-- ejecutaba ninguna aserción de este fichero.
insert into public.trabajo_alcance(trabajo_id, tipo_registro, nivel_detalle, cantidad)
select t.id, 'INICIAL', 'IDENTIFICADOS', 2 from public.trabajos t where t.plan_id = '9001-01-01';

create temp table k (n text primary key, v text);
grant all on k to authenticated;
insert into k select 'centro', id::text from public.trabajos where plan_id = '9001-01-01';
insert into k select 'taller', id::text from public.trabajos where plan_id = '9001-01-02';
insert into k select 'f1', min(id)::text from public.trabajo_equipos;
insert into k select 'f2', max(id)::text from public.trabajo_equipos;
create function pg_temp.k(p text) returns text language sql as $$ select v from k where n = p $$;
grant execute on function pg_temp.k(text) to authenticated;
create function pg_temp.ruta(p_trabajo text, p_clave text) returns text language sql
  as $$ select p_trabajo || '/' || p_clave || '.png' $$;
grant execute on function pg_temp.ruta(text, text) to authenticated;

-- El técnico termina los dos equipos y registra el resultado: eso es el servicio hecho en el centro.
select public.fn_trabajo_equipo_terminar('00000000-0000-4000-8000-0000000a0001', pg_temp.k('f1')::bigint,
  date '2026-12-20', null, '00000000-0000-0000-0000-00000000e102', 'MOVIL');
select public.fn_trabajo_equipo_terminar('00000000-0000-4000-8000-0000000a0002', pg_temp.k('f2')::bigint,
  date '2026-12-20', null, '00000000-0000-0000-0000-00000000e102', 'MOVIL');
select public.fn_trabajo_registrar_resultado('00000000-0000-4000-8000-0000000a0003', pg_temp.k('centro')::bigint,
  date '2026-12-20', null, null, null, '00000000-0000-0000-0000-00000000e102', 'MOVIL');

-- 1. Antes de este cambio esto no se podía: el tipo solo admitía RECOGIDA y ENTREGA.
select lives_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-0000000b0001',
  '00000000-0000-4000-8000-0000000a0003', array[%s, %s]::bigint[], 2, null, 'El cliente no está',
  '00000000-0000-0000-0000-00000000e102', 'MOVIL') $$, pg_temp.k('f1'), pg_temp.k('f2')),
  '1. el resultado de un mantenimiento en el centro admite justificante');

-- 2. Queda guardado como SERVICIO, no como recogida ni entrega.
select is((select tipo from public.justificantes where clave_operacion = '00000000-0000-4000-8000-0000000b0001'),
  'SERVICIO', '2. el tipo del justificante es SERVICIO');

-- 3. Sin firma no acredita nada, como en el resto de justificantes.
select is((select acredita from public.justificantes where clave_operacion = '00000000-0000-4000-8000-0000000b0001'),
  '{}'::text[], '3. sin firma no acredita nada');

-- 4. El motivo queda guardado.
select is((select motivo_sin_firma from public.justificantes where clave_operacion = '00000000-0000-4000-8000-0000000b0001'),
  'El cliente no está', '4. el motivo de «Sin firma» queda guardado');

-- 5. Con los equipos enseñados, el detalle es el de la operación.
select is((select detalle_equipos from public.justificantes where clave_operacion = '00000000-0000-4000-8000-0000000b0001'),
  'OPERACION', '5. con equipos enseñados, detalle de la operación');

-- 6. No es una recogida: no guarda equipos movidos.
select is((select equipos_movidos from public.justificantes where clave_operacion = '00000000-0000-4000-8000-0000000b0001'),
  null::jsonb, '6. un servicio no mueve equipos');

-- 7. Una sola vez por operación.
select throws_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-0000000b0002',
  '00000000-0000-4000-8000-0000000a0003', array[%s]::bigint[], 1, null, 'El cliente no está',
  '00000000-0000-0000-0000-00000000e102', 'MOVIL') $$, pg_temp.k('f1')), 'P0001',
  'Esta recogida o entrega ya tiene su justificante', '7. un servicio, un solo justificante');

-- 8. Deja su evento, como los demás.
select is((select count(*)::int from public.eventos where tipo = 'justificante_registrar'), 1,
  '8. el justificante del servicio deja su evento');

-- 9. Con firma acredita el servicio prestado: ni traslado ni devolución.
insert into public.trabajos(plan_id, tipo, donde_se_hace, tecnico_id)
values ('9001-01-03', 'MANTENIMIENTO', 'CENTRO', '00000000-0000-0000-0000-00000000e102');
insert into k select 'centro2', max(id)::text from public.trabajos;
insert into public.trabajo_equipos(trabajo_id, cantidad)
select pg_temp.k('centro2')::bigint, 1;
insert into k select 'f3', max(id)::text from public.trabajo_equipos;
insert into public.trabajo_alcance(trabajo_id, tipo_registro, nivel_detalle, cantidad)
select pg_temp.k('centro2')::bigint, 'INICIAL', 'CANTIDAD', 1;
select public.fn_trabajo_equipo_terminar('00000000-0000-4000-8000-0000000a0004', pg_temp.k('f3')::bigint,
  date '2026-12-20', null, '00000000-0000-0000-0000-00000000e102', 'MOVIL');
select public.fn_trabajo_registrar_resultado('00000000-0000-4000-8000-0000000a0005', pg_temp.k('centro2')::bigint,
  date '2026-12-20', null, null, null, '00000000-0000-0000-0000-00000000e102', 'MOVIL');
insert into storage.objects(bucket_id, name)
values ('firmas', pg_temp.ruta(pg_temp.k('centro2'), '00000000-0000-4000-8000-0000000b0003'));
select lives_ok(format($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-0000000b0003',
  '00000000-0000-4000-8000-0000000a0005', array[%s]::bigint[], 1, %L, null,
  '00000000-0000-0000-0000-00000000e102', 'MOVIL') $$, pg_temp.k('f3'),
  pg_temp.ruta(pg_temp.k('centro2'), '00000000-0000-4000-8000-0000000b0003')),
  '9. el servicio se puede firmar');
select is((select acredita from public.justificantes where clave_operacion = '00000000-0000-4000-8000-0000000b0003'),
  array['SERVICIO'], '10. la firma del servicio acredita el servicio prestado');

-- 11. Un trabajo de TALLER no lleva justificante de servicio: allí lo que se firma es la entrega.
select public.fn_trabajo_registrar_resultado('00000000-0000-4000-8000-0000000a0006', pg_temp.k('taller')::bigint,
  date '2026-12-20', false, null, null, '00000000-0000-0000-0000-00000000e102', 'MOVIL');
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-0000000b0004',
  '00000000-0000-4000-8000-0000000a0006', null, 1, null, 'El cliente no está',
  '00000000-0000-0000-0000-00000000e102', 'MOVIL') $$, 'P0001',
  'El justificante de servicio es solo de un mantenimiento hecho en el centro',
  '11. un trabajo de taller no lleva justificante de servicio');

-- 12. El límite de la tabla admite los tres tipos y ninguno más.
select throws_ok($$ insert into public.justificantes
  (clave_operacion, operacion_clave, tipo, trabajo_id, fecha, firmado, motivo_sin_firma, cantidad_firmada, creado_por)
  values (gen_random_uuid(), gen_random_uuid(), 'OTRA_COSA', 1, date '2026-12-20', false, 'Motivo ficticio', 1,
          '00000000-0000-0000-0000-00000000e101') $$, '23514', null, '12. ningún tipo fuera de los tres');

-- 13 y 14. La capacidad propia (P1 del dictamen de #525): el móvil pregunta por ESTA, no por la general.
-- Un servidor anterior no tiene esta función y, con eso, el móvil no ofrece la firma del servicio.
select is(public.fn_capacidad_justificante_servicio(), true, '13. el servidor dice que admite el justificante de servicio');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'fn_capacidad_justificante_servicio'),
  1, '14. la capacidad del servicio es una función aparte de la general');

select * from finish();
rollback;
