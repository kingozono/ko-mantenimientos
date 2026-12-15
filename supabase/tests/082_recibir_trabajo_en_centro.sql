-- BD-14/BD-16 · D-T2 = C (15/12/2026 23:12): un equipo de un trabajo que se hace «en el centro» se recibe en el taller SIN cambiar el trabajo.
-- Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000082a1'), ('00000000-0000-0000-0000-0000000082a2'), ('00000000-0000-0000-0000-0000000082a3');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000082a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000082a2', 'Técnico ficticio', 'tecnico', true), ('00000000-0000-0000-0000-0000000082a3', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '86', 'Centro ficticio 86' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, donde_se_hace)
select '9001-86-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO', 'CENTRO' from public.centros where numero = '86';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-' || n from public.centros, generate_series(1, 2) n;

create temp table r (n text primary key, v text);
grant all on r to public;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000082' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;

insert into r values ('t', public.fn_trabajo_abrir(pg_temp.k(1), '9001-86-01', 'MTO', 'SIN_CANTIDAD', null, null,
  array(select id from public.equipos order by id), '00000000-0000-0000-0000-0000000082a1', 'OFICINA')::text);
select is((select donde_se_hace from public.trabajos where id = (select v::bigint from r where n = 't')), 'CENTRO', '1. el trabajo se hace en el centro');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000082a1', 'role', 'authenticated')::text, true);
set local role authenticated;
insert into r values ('prever', pg_temp.intenta(format($$ select public.fn_transporte_prever(pg_temp.k(2), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 1, null, null) $$, (select v from r where n = 't'))));
select is((select v from r where n = 'prever'), 'ok', '2. se prevé la entrada de sus equipos al taller (antes se rechazaba)');
insert into r values ('llega', pg_temp.intenta($$ select public.fn_transporte_llegada(pg_temp.k(3), (select id from public.transportes where clave_operacion = pg_temp.k(2)), current_date) $$));
reset role; select set_config('request.jwt.claims', '', true);
select is((select v from r where n = 'llega'), 'ok', '3. la llegada recibe los equipos');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 't') and situacion = 'EN_TALLER'), 2, '4. los dos equipos quedan en el taller');
select is((select donde_se_hace || '|' || tipo || '|' || estado from public.trabajos where id = (select v::bigint from r where n = 't')), 'CENTRO|MANTENIMIENTO|ABIERTO',
  '5. y el trabajo no cambia: sigue siendo del centro, el mismo tipo y abierto');
select is((select count(*)::int from public.trabajos where plan_id = '9001-86-01'), 1, '6. no se abre ningún otro trabajo');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recibir' and (datos ->> 'trabajo_id')::bigint = (select v::bigint from r where n = 't')), 2, '7. cada equipo deja su evento de recepción');
-- recibir directo, por el técnico del trabajo
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-3' from public.centros where numero = '86';
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion) select (select v::bigint from r where n = 't'), max(id), 1, 'EN_CLIENTE' from public.equipos;
select ok(public.fn_trabajo_recibir(pg_temp.k(4), (select max(id) from public.trabajo_equipos), null, 'TECNICO', null, '00000000-0000-0000-0000-0000000082a1') is not null,
  '8. fn_trabajo_recibir recibe un equipo de un trabajo del centro');
select is((select situacion from public.trabajo_equipos where id = (select max(id) from public.trabajo_equipos)), 'EN_TALLER', '9. y queda en el taller');

-- ===================== P1 de la revisión (16/12/2026): un equipo recibido en el taller no se pierde al cerrar =====================
create function pg_temp.of() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000082a1'::uuid $$;
create function pg_temp.sin_sesion() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
-- Da el resultado REALIZADO al trabajo (el cierre lo exige) sin pasar por las comprobaciones de equipos del resultado.
create function pg_temp.realiza(t bigint) returns text language plpgsql as $$
begin
  insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, creado_por)
  select w.plan_id, w.id, 'MANTENIMIENTO', 'REALIZADO', current_date, current_date, pg_temp.of() from public.trabajos w where w.id = t;
  return 'ok';
exception when others then return 'error:' || sqlerrm; end $$;
select has_column('public', 'trabajo_equipos', 'recibido_en', '10. trabajo_equipos.recibido_en existe');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 't') and situacion = 'EN_TALLER' and recibido_en is not null), 3,
  '11. las tres filas recibidas en el taller llevan su marca recibido_en');
select is(pg_temp.realiza((select v::bigint from r where n = 't')), 'ok',
  '12. se registra el resultado REALIZADO del trabajo del centro');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_cerrar(pg_temp.k(11), %s, null, pg_temp.of(), 'OFICINA') $$, (select v from r where n = 't'))), 'error:Quedan 3 equipos por entregar',
  '13. P1: con equipos EN_TALLER, el trabajo del centro NO se cierra');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = (select v::bigint from r where n = 't')), 'Quedan 3 equipos por entregar', '14. la vista de progreso da el mismo motivo');
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = current_date where trabajo_id = (select v::bigint from r where n = 't');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_cerrar(pg_temp.k(12), %s, null, pg_temp.of(), 'OFICINA') $$, (select v from r where n = 't'))), 'error:Quedan 3 equipos por entregar',
  '15. P1: recibidos en el taller y ya TERMINADOS siguen exigiendo entrega, aunque el trabajo sea del centro');
select ok((select bool_and(u.situacion = 'TERMINADO') and count(*) = 3 from public.fn_equipos_ubicacion() u where u.trabajo_id = (select v::bigint from r where n = 't')),
  '16. la ubicación sigue devolviendo esos equipos (no se pierden)');
select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = (select v::bigint from r where n = 't') and situacion = 'EN_CLIENTE'), 0,
  '17. y ninguno sale como EN_CLIENTE');
-- Un técnico que no ve el trabajo (es de otro técnico) solo ve la ubicación física: el equipo recibido sigue «en el taller», no «en el cliente»
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000082a3' where id = (select v::bigint from r where n = 't');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000082a2', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.fn_equipos_ubicacion() u where u.trabajo_id is null and u.situacion = 'EN_TALLER'), 3,
  '17b. P1: a un técnico sin acceso al trabajo, los 3 equipos recibidos y terminados le salen EN_TALLER (no EN_CLIENTE)');
reset role; select set_config('request.jwt.claims', '', true);
select ok(public.fn_trabajo_entregar(pg_temp.k(13), (select v::bigint from r where n = 't'), current_date, null, pg_temp.of(), 'OFICINA') is not null, '18. se entregan');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_cerrar(pg_temp.k(14), %s, null, pg_temp.of(), 'OFICINA') $$, (select v from r where n = 't'))), 'ok',
  '19. entregados, el trabajo ya se cierra');

-- Recepción parcial: la fila que se parte también lleva la marca
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, donde_se_hace)
select '9001-86-02', id, 12, 'SIN_CANTIDAD', 'ACTIVO', 'CENTRO' from public.centros where numero = '86';
insert into r values ('p', public.fn_trabajo_abrir(pg_temp.k(20), '9001-86-02', 'MTO', 'SIN_CANTIDAD', null, null, '{}', pg_temp.of(), 'OFICINA')::text);
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion) select (select v::bigint from r where n = 'p'), null, 3, 'EN_CLIENTE';
select ok(public.fn_trabajo_recibir(pg_temp.k(21), (select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'p')), 1, 'TECNICO', null, pg_temp.of()) is not null,
  '20. se recibe 1 de un bloque de 3 en el taller');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'p') and situacion = 'EN_TALLER' and recibido_en is not null and cantidad = 1), 1,
  '21. la fila nueva (1 unidad) lleva la marca recibido_en');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'p') and recibido_en is null and cantidad = 2), 1, '22. y el resto del bloque (2) no la lleva');

-- Sin regresión: un trabajo del centro cuyos equipos se mantienen allí (nunca entran al taller) se cierra como siempre
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, donde_se_hace)
select '9001-86-03', id, 12, 'SIN_CANTIDAD', 'ACTIVO', 'CENTRO' from public.centros where numero = '86';
insert into r values ('c', public.fn_trabajo_abrir(pg_temp.k(30), '9001-86-03', 'MTO', 'SIN_CANTIDAD', null, null, array[(select min(id) from public.equipos)], pg_temp.of(), 'OFICINA')::text);
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = current_date where trabajo_id = (select v::bigint from r where n = 'c');
select is(pg_temp.realiza((select v::bigint from r where n = 'c')), 'ok', '23. resultado del trabajo del centro');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_cerrar(pg_temp.k(32), %s, null, pg_temp.of(), 'OFICINA') $$, (select v from r where n = 'c'))), 'ok',
  '24. sin regresión: equipos TERMINADOS en el centro (sin pasar por el taller) se cierra sin entrega');

-- fn_trabajo_terminar (DIA) con un equipo recibido en el taller
insert into r values ('d', public.fn_trabajo_abrir(pg_temp.k(40), null, 'DIA', 'SIN_CANTIDAD', null, null, '{}', pg_temp.of(), 'OFICINA', (select id from public.centros where numero = '86'))::text);
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select v::bigint from r where n = 'd');   -- explícito: un DIA sin plan nace en el taller
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, terminado_en, recibido_en) select (select v::bigint from r where n = 'd'), (select min(id) from public.equipos), 1, 'TERMINADO', current_date, now();
select is(pg_temp.intenta(format($$ select public.fn_trabajo_terminar(pg_temp.k(41), %s, 'Diagnóstico hecho', 'RESUELTO', null, null, null, null, '{}', pg_temp.of(), 'OFICINA') $$, (select v from r where n = 'd'))),
  'error:Quedan 1 equipos por entregar', '25. P1: terminar un DIA con un equipo recibido en el taller y sin entregar se rechaza');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'd')), 'ABIERTO', '26. y el DIA sigue abierto');

insert into r values ('d2', public.fn_trabajo_abrir(pg_temp.k(42), null, 'DIA', 'SIN_CANTIDAD', null, null, '{}', pg_temp.of(), 'OFICINA', (select id from public.centros where numero = '86'))::text);
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select v::bigint from r where n = 'd2');
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion) select (select v::bigint from r where n = 'd2'), (select max(id) from public.equipos), 1, 'RECOGIDO';
select is(pg_temp.intenta(format($$ select public.fn_trabajo_terminar(pg_temp.k(43), %s, 'Diagnóstico hecho', 'RESUELTO', null, null, null, null, '{}', pg_temp.of(), 'OFICINA') $$, (select v from r where n = 'd2'))),
  'error:Quedan 1 equipos por entregar', '26b. un DIA del centro con un equipo RECOGIDO tampoco se termina');

-- Hermano de main: fn_trabajo_recoger sobre un trabajo del centro deja RECOGIDO y tampoco deja cerrar
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, donde_se_hace)
select '9001-86-04', id, 12, 'SIN_CANTIDAD', 'ACTIVO', 'CENTRO' from public.centros where numero = '86';
insert into r values ('rc', public.fn_trabajo_abrir(pg_temp.k(50), '9001-86-04', 'MTO', 'SIN_CANTIDAD', null, null, array[(select max(id) from public.equipos where numero_serie = 'FIC-86-2')], pg_temp.of(), 'OFICINA')::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recoger(pg_temp.k(51), %s, current_date, pg_temp.of(), 'OFICINA', null) $$, (select v from r where n = 'rc'))), 'ok', '27. se recoge un equipo de un trabajo del centro');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'rc') and situacion = 'RECOGIDO'), 1, '28. queda RECOGIDO');
select is(pg_temp.realiza((select v::bigint from r where n = 'rc')), 'ok', '29. resultado registrado');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_cerrar(pg_temp.k(53), %s, null, pg_temp.of(), 'OFICINA') $$, (select v from r where n = 'rc'))), 'error:Quedan 1 equipos por entregar',
  '30. un RECOGIDO nunca deja cerrar, tampoco en un trabajo del centro');

select * from finish();
rollback;
