-- Encargo 2A, parte 1 (decisiones de administración del 21/12/2026): traslado REP → MTP desde un trabajo abierto, guarda contra
-- el mismo equipo bajo custodia de dos trabajos, reparación cerrada como «Pasa a otro trabajo» sin servicio falso ni pedido,
-- y la entrega de un trabajo que ya no borra la custodia de otro. Todo con las funciones reales. Solo datos ficticios (9001).
-- Decisión 5 (22/12): solo se traslada de una reparación a un mantenimiento (MTO o MTP) o de un mantenimiento a una reparación.
-- Decisión 6 (22/12, 10:18): y de una incidencia a una reparación (la INC se termina después como «Pasa a otro trabajo»).
begin;
create extension if not exists pgtap with schema extensions;
select plan(126);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000098a1'), ('00000000-0000-0000-0000-0000000098a2'),
  ('00000000-0000-0000-0000-0000000098a3'), ('00000000-0000-0000-0000-0000000098a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000098a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000098a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000098a3', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000098a4', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio 9001');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('98'), ('99')) x(n)
  where codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 98', 'TR-98-' || n from public.centros c, generate_series(1, 31) n where c.numero = '98';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 98', 'TR-99-1' from public.centros c where c.numero = '99';

create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-0000-0098-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000098%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.codigo(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.eq(n int) returns bigint language sql security definer as
  $$ select id from public.equipos where numero_serie = 'TR-98-' || n $$;
create function pg_temp.v(p text) returns bigint language sql security definer as $$ select v from k where n = p $$;
create function pg_temp.f(p_trabajo bigint, p_equipo bigint) returns public.trabajo_equipos language sql security definer as
  $$ select * from public.trabajo_equipos where trabajo_id = p_trabajo and equipo_id = p_equipo and not anulado $$;
create function pg_temp.prog(p_trabajo bigint) returns public.v_trabajos_progreso language sql security definer as
  $$ select * from public.v_trabajos_progreso where trabajo_id = p_trabajo $$;
create function pg_temp.ev(p_clave uuid) returns jsonb language sql security definer as
  $$ select datos from public.eventos where clave_operacion = p_clave $$;
create function pg_temp.centro(p text) returns bigint language sql security definer as
  $$ select id from public.centros where numero = p $$;
create function pg_temp.abrir(p_n int, p_tipo text, p_equipos bigint[], p_origen bigint default null, p_centro text default '98')
  returns bigint language sql as
  $$ select public.fn_trabajo_abrir(pg_temp.c(p_n), null, p_tipo, 'IDENTIFICADOS', null, 'ficticio', p_equipos, null, 'OFICINA',
                                    pg_temp.centro(p_centro), p_origen) $$;
create function pg_temp.recibir(p_n int, p_fila bigint) returns bigint language sql as
  $$ select public.fn_trabajo_recibir(pg_temp.c(p_n), p_fila, null, 'MENSAJERIA_CLIENTE', null) $$;
create function pg_temp.ubic(p_equipo bigint) returns record language sql security definer as
  $$ select situacion, trabajo_id, trabajos_abiertos from public.v_equipos_situacion where equipo_id = p_equipo $$;

select pg_temp.como('a1');
set local role authenticated;

-- 1. REP → MTP enlazado: traslado en la misma operación (A1–A5 del informe) ----------------------------------------------
insert into k values ('rep1', pg_temp.abrir(1, 'REP', array[pg_temp.eq(1)]));
insert into k values ('frep1', (pg_temp.f(pg_temp.v('rep1'), pg_temp.eq(1))).id);
select lives_ok($$ select pg_temp.recibir(2, pg_temp.v('frep1')) $$, '1. la REP recibe el equipo en el taller');
insert into k values ('mtp1', pg_temp.abrir(3, 'MTP', array[pg_temp.eq(1)], pg_temp.v('rep1')));
insert into k values ('fmtp1', (pg_temp.f(pg_temp.v('mtp1'), pg_temp.eq(1))).id);
select is((pg_temp.f(pg_temp.v('mtp1'), pg_temp.eq(1))).situacion, 'EN_TALLER', '2. el MTP enlazado nace con el equipo EN_TALLER (sin segunda recepción)');
select is((pg_temp.f(pg_temp.v('mtp1'), pg_temp.eq(1))).recibido_en, (select recibido_en from public.trabajo_equipos where id = pg_temp.v('frep1')),
  '3. con la misma marca recibido_en que la REP');
select is((pg_temp.f(pg_temp.v('mtp1'), pg_temp.eq(1))).traslado_de, pg_temp.v('frep1'), '4. la fila destino apunta a la de origen');
select is(((select situacion from public.trabajo_equipos where id = pg_temp.v('frep1')),
           (select trasladado_a from public.trabajo_equipos where id = pg_temp.v('frep1'))),
  ('TRASLADADO'::text, pg_temp.v('fmtp1')), '5. la fila de la REP queda TRASLADADO hacia la del MTP (no entregada)');
select is(pg_temp.ev(pg_temp.c(3)) -> 'trasladados' -> 0 ->> 'fila_destino', pg_temp.v('fmtp1')::text, '6. el evento de la apertura dice qué se trasladó');
select is(pg_temp.abrir(3, 'MTP', array[pg_temp.eq(1)], pg_temp.v('rep1')), pg_temp.v('mtp1'), '7. el reintento con la misma clave devuelve el mismo MTP…');
reset role;
select is((select count(*)::int from public.trabajo_equipos where equipo_id = pg_temp.eq(1) and not anulado), 2, '8. …sin crear ni trasladar nada más');
select is((select array_agg(cantidad) from public.trabajo_alcance where trabajo_id = pg_temp.v('mtp1')), array[1], '8b. el alcance del MTP es el equipo trasladado (sin ajustes)');
select pg_temp.como('a1');
set local role authenticated;

-- Equipos y Taller ven UN trabajo, el destino (A4).
select is(pg_temp.ubic(pg_temp.eq(1)), row('EN_TALLER'::text, pg_temp.v('mtp1'), 1)::record, '9. Equipos: en el taller por el MTP, un solo trabajo abierto');
reset role;
select is((select count(*)::int from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
           where te.equipo_id = pg_temp.eq(1) and not te.anulado and t.estado = 'ABIERTO'
             and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL', 'TERMINADO')), 1,
  '10. Taller (sus cuatro situaciones): el equipo aparece una sola vez');
select pg_temp.como('a1');
set local role authenticated;

-- Lo que llegue tarde sobre la fila de origen se rechaza de forma visible (P0001).
select is(pg_temp.intentar($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(4), pg_temp.v('frep1'), current_date) $$),
  format('El equipo pasó al trabajo T-%s: anótalo allí', lpad(pg_temp.v('mtp1')::text, 5, '0')), '11. terminar en la fila de origen: rechazo con el destino');
select is(pg_temp.codigo($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(4), pg_temp.v('frep1'), current_date) $$), 'P0001',
  '12. con código P0001 (la cola lo muestra como rechazo, no como «ya registrado»)');
select is(pg_temp.intentar($$ select public.fn_trabajo_equipo_situacion(pg_temp.c(5), pg_temp.v('frep1'), 'PARCIAL') $$),
  format('El equipo pasó al trabajo T-%s: anótalo allí', lpad(pg_temp.v('mtp1')::text, 5, '0')), '13. dejarlo a medias en el origen: rechazo');
select is(pg_temp.intentar($$ select public.fn_rectificar(pg_temp.c(6), 'trabajo_equipos', pg_temp.v('frep1'), 'prueba', 'EN_TALLER') $$),
  format('El equipo pasó al trabajo T-%s: anótalo allí', lpad(pg_temp.v('mtp1')::text, 5, '0')), '14. rectificar la fila de origen: rechazo');
select pg_temp.como('a3');
select is(pg_temp.intentar($$ select public.fn_movil_enviar(pg_temp.c(7), 'trabajo_equipo_terminar',
            jsonb_build_object('trabajo_equipo_id', pg_temp.v('frep1'), 'fecha', current_date), now() - interval '1 hour') $$),
  format('El equipo pasó al trabajo T-%s: anótalo allí', lpad(pg_temp.v('mtp1')::text, 5, '0')),
  '15. por la cola del móvil (hecho antes del traslado): rechazo visible, no se aplica en silencio');
select pg_temp.como('a1');

-- 2. Cierre de la REP «Pasa a otro trabajo» (decisión 3) ---------------------------------------------------------------
select is(((pg_temp.prog(pg_temp.v('rep1'))).pasa_a_otro_trabajo, (pg_temp.prog(pg_temp.v('rep1'))).motivo_no_cerrable,
           (pg_temp.prog(pg_temp.v('rep1'))).trasladados, (pg_temp.prog(pg_temp.v('rep1'))).completo),
  (true, null::text, 1, false), '16. progreso de la REP: pasó entera a otro trabajo, se puede cerrar, no está «completa»');
select is(pg_temp.intentar($$ select public.fn_trabajo_registrar_resultado(pg_temp.c(8), pg_temp.v('rep1'), current_date, true) $$),
  'No queda nada que reparar ni mantener en este trabajo (sus equipos pasaron a otro trabajo o se dieron de baja sin reparar): se cierra sin resultado',
  '17. no se registra un resultado (ni REALIZADO ni PARCIAL) falso');
reset role;
select is(pg_temp.intentar(format('select public.fn_pedidos_contenido(array[%s]::bigint[], current_date)', pg_temp.v('rep1'))),
  format('El trabajo %s se cierra sin reparar nada (sus equipos pasaron a otro trabajo o se dieron de baja): no lleva pedido', pg_temp.v('rep1')), '18. no lleva pedido de reparación');
select pg_temp.como('a1');
set local role authenticated;
select lives_ok($$ select public.fn_trabajo_cerrar(pg_temp.c(9), pg_temp.v('rep1'), 'Pasa al mantenimiento') $$, '19. la REP se cierra sin entrega ficticia');
reset role;
select is((select estado from public.trabajos where id = pg_temp.v('rep1')), 'CERRADO', '20. queda CERRADA');
select is((select resuelto from public.trabajo_terminados where trabajo_id = pg_temp.v('rep1')), 'PASA_A_OTRO', '21. como «Pasa a otro trabajo»');
select is(pg_temp.ev(pg_temp.c(9)) -> 'trabajos_destino', jsonb_build_array(pg_temp.v('mtp1')), '22. el evento enlaza el trabajo destino');
select is((select count(*)::int from public.servicios where trabajo_id = pg_temp.v('rep1')), 0, '23. sin servicio REPARACION de ningún tipo');
select pg_temp.como('a1');
set local role authenticated;

-- El MTP sigue solo: terminar, resultado, entregar y cerrar, sin otra recepción (A6–A12).
select lives_ok($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(10), pg_temp.v('fmtp1'), current_date) $$, '24. el MTP termina el equipo sin recibirlo otra vez');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(pg_temp.c(11), pg_temp.v('mtp1'), current_date) $$, '25. resultado del MTP');
select is(public.fn_trabajo_entregar(pg_temp.c(12), pg_temp.v('mtp1'), current_date), 1, '26. se entrega desde el MTP');
select lives_ok($$ select public.fn_trabajo_cerrar(pg_temp.c(13), pg_temp.v('mtp1'), null) $$, '27. y se cierra');

-- 3. Traslado de un equipo YA reparado a un MTP que ya existe (fn_trabajo_trasladar) ------------------------------------
insert into k values ('rep2', pg_temp.abrir(20, 'REP', array[pg_temp.eq(2)]));
select pg_temp.recibir(21, (pg_temp.f(pg_temp.v('rep2'), pg_temp.eq(2))).id);
select public.fn_trabajo_equipo_terminar(pg_temp.c(22), (pg_temp.f(pg_temp.v('rep2'), pg_temp.eq(2))).id, current_date);
insert into k values ('mtp2', pg_temp.abrir(23, 'MTP', array[pg_temp.eq(3)]));
select is(public.fn_trabajo_trasladar(pg_temp.c(24), pg_temp.v('rep2'), pg_temp.v('mtp2'), array[pg_temp.eq(2)]), pg_temp.v('mtp2'),
  '28. fn_trabajo_trasladar a un MTP abierto');
select is((pg_temp.f(pg_temp.v('mtp2'), pg_temp.eq(2))).situacion, 'EN_TALLER', '29. en el MTP entra EN_TALLER (su mantenimiento está por hacer)');
select isnt((pg_temp.f(pg_temp.v('mtp2'), pg_temp.eq(2))).recibido_en, null, '30. con recibido_en copiado');
reset role;
select is((select a.cantidad from public.trabajo_alcance a where a.trabajo_id = pg_temp.v('mtp2') order by a.id desc limit 1), 2,
  '31. el alcance del MTP crece en uno (ajuste con motivo)');
select is((select terminado_en from public.trabajo_equipos where trabajo_id = pg_temp.v('rep2') and equipo_id = pg_temp.eq(2)), current_date,
  '32. la fila de la REP conserva su fecha de terminado');
select pg_temp.como('a1');
set local role authenticated;
select is(((pg_temp.prog(pg_temp.v('rep2'))).completo, (pg_temp.prog(pg_temp.v('rep2'))).pasa_a_otro_trabajo), (true, false),
  '33. la REP reparada sigue completa y no «pasa a otro trabajo»');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(pg_temp.c(25), pg_temp.v('rep2'), current_date) $$, '34. la REP registra su REALIZADO…');
select lives_ok($$ select public.fn_trabajo_cerrar(pg_temp.c(26), pg_temp.v('rep2'), null) $$, '35. …y se cierra sin entregar (se entrega desde el MTP)');
select is(public.fn_trabajo_trasladar(pg_temp.c(24), pg_temp.v('rep2'), pg_temp.v('mtp2'), array[pg_temp.eq(2)]), pg_temp.v('mtp2'),
  '36. reintento con la misma clave: lo mismo');
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(24), pg_temp.v('rep2'), pg_temp.v('mtp2'), array[pg_temp.eq(3)]) $$),
  format('La clave %s ya se usó con otros datos', pg_temp.c(24)), '37. misma clave con otros datos: error');

-- Reglas del traslado.
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(27), pg_temp.v('rep2'), pg_temp.v('mtp2'), array[pg_temp.eq(2)]) $$),
  format('Solo se traslada desde un trabajo abierto: T-%s está cerrado', lpad(pg_temp.v('rep2')::text, 5, '0')), '38. desde un origen cerrado, no');
insert into k values ('rep3', pg_temp.abrir(28, 'REP', array[pg_temp.eq(4)]));
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(29), pg_temp.v('rep3'), pg_temp.v('mtp2'), array[pg_temp.eq(4)]) $$),
  format('El equipo no está en el taller por el trabajo T-%s: no hay nada que trasladar (situación EN_CLIENTE)', lpad(pg_temp.v('rep3')::text, 5, '0')),
  '39. un equipo EN_CLIENTE no se traslada');
insert into k values ('rep99', pg_temp.abrir(30, 'REP', array[(select id from public.equipos where numero_serie = 'TR-99-1')], null, '99'));
select pg_temp.recibir(31, (pg_temp.f(pg_temp.v('rep99'), (select id from public.equipos where numero_serie = 'TR-99-1'))).id);
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(32), pg_temp.v('rep99'), pg_temp.v('mtp2'),
                                array[(select id from public.equipos where numero_serie = 'TR-99-1')]) $$),
  'Los dos trabajos tienen que ser del mismo centro', '40. entre centros distintos, no');
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(33), pg_temp.v('mtp2'), pg_temp.v('mtp2'), array[pg_temp.eq(3)]) $$),
  'El trabajo de origen y el de destino son el mismo', '41. al mismo trabajo, no');

-- 4. Guarda: un equipo bajo custodia no entra en otro trabajo (decisión 2) ------------------------------------------------
select pg_temp.recibir(34, (pg_temp.f(pg_temp.v('rep3'), pg_temp.eq(4))).id);
select is(pg_temp.intentar($$ select pg_temp.abrir(35, 'REP', array[pg_temp.eq(4)]) $$),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('rep3')::text, 5, '0')),
  '42. abrir otro trabajo con un equipo que está en el taller: se impide');
select is(pg_temp.intentar($$ select pg_temp.abrir(36, 'MTP', array[pg_temp.eq(4)], pg_temp.v('rep2')) $$),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('rep3')::text, 5, '0')),
  '43. tampoco enlazando con OTRO origen (el que no lo tiene)');
insert into k values ('rep4', public.fn_trabajo_abrir(pg_temp.c(37), null, 'REP', 'CANTIDAD', 1, 'ficticio', '{}', null, 'OFICINA', pg_temp.centro('98')));
select is(pg_temp.intentar(format('select public.fn_trabajo_identificar(%L, %s, p_equipo_id => %s)', pg_temp.c(38), pg_temp.v('rep4'), pg_temp.eq(4))),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('rep3')::text, 5, '0')),
  '44. ni identificarlo en otro trabajo');
-- Dos trabajos con el mismo equipo en el cliente: se admite; la segunda recepción, no (B1–B3).
insert into k values ('rep5', pg_temp.abrir(39, 'REP', array[pg_temp.eq(5)]));
insert into k values ('rep6', pg_temp.abrir(40, 'MTP', array[pg_temp.eq(5)]));   -- un MTP: REP → MTP es un traslado permitido (decisión 5)
select lives_ok($$ select pg_temp.recibir(41, (pg_temp.f(pg_temp.v('rep5'), pg_temp.eq(5))).id) $$, '45. se recibe en el primero');
select is(pg_temp.intentar($$ select pg_temp.recibir(42, (pg_temp.f(pg_temp.v('rep6'), pg_temp.eq(5))).id) $$),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('rep5')::text, 5, '0')),
  '46. la segunda recepción en otro trabajo: rechazo');
select is(pg_temp.intentar($$ select public.fn_trabajo_equipo_situacion(pg_temp.c(43), (pg_temp.f(pg_temp.v('rep6'), pg_temp.eq(5))).id, 'EN_TALLER') $$),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('rep5')::text, 5, '0')),
  '47. ni pasándolo a EN_TALLER a mano');
select is(pg_temp.intentar($$ select public.fn_trabajo_recoger(pg_temp.c(44), pg_temp.v('rep6'), current_date) $$),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('rep5')::text, 5, '0')),
  '48. ni recogiéndolo');
-- Al técnico que no ve el trabajo que lo tiene no se le dice cuál.
select lives_ok($$ select public.fn_trabajo_asignar(pg_temp.c(45), pg_temp.v('rep5'), '00000000-0000-0000-0000-0000000098a3'::uuid, null, 'OFICINA') $$,
  '49. la REP que lo tiene se asigna a un técnico');
select pg_temp.como('a4');
select is(pg_temp.intentar($$ select pg_temp.recibir(46, (pg_temp.f(pg_temp.v('rep6'), pg_temp.eq(5))).id) $$),
  'El equipo está en el taller por otro trabajo: no puede estar en dos trabajos a la vez. Avisa a la oficina',
  '50. otro técnico recibe el rechazo sin el número del trabajo ajeno');
-- Permisos del traslado.
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(47), pg_temp.v('rep5'), pg_temp.v('rep6'), array[pg_temp.eq(5)]) $$),
  'Solo trasladas entre trabajos tuyos o sin asignar', '51. un técnico no traslada desde un trabajo ajeno');
select pg_temp.como('a3');
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(48), pg_temp.v('rep5'), pg_temp.v('rep6'), array[pg_temp.eq(5)]) $$),
  'ok', '52. el técnico del trabajo sí (el equipo EN_CLIENTE del destino pasa a EN_TALLER)');
reset role;
select is(((pg_temp.f(pg_temp.v('rep6'), pg_temp.eq(5))).situacion, (pg_temp.f(pg_temp.v('rep6'), pg_temp.eq(5))).traslado_de),
  ('EN_TALLER'::text, (select id from public.trabajo_equipos where trabajo_id = pg_temp.v('rep5') and equipo_id = pg_temp.eq(5))),
  '53. la fila que ya existía en el destino se reutiliza (sin duplicar el equipo)');
select is((select count(*)::int from public.trabajo_alcance where trabajo_id = pg_temp.v('rep6')), 1, '54. y el alcance del destino no cambia');
select pg_temp.como('a1');
set local role authenticated;

-- Enlazar con un origen CERRADO se sigue admitiendo, sin traslado.
insert into k values ('mtp3', pg_temp.abrir(49, 'MTP', array[pg_temp.eq(6)], pg_temp.v('rep1')));
select is((pg_temp.f(pg_temp.v('mtp3'), pg_temp.eq(6))).situacion, 'EN_CLIENTE', '55. enlace con un origen cerrado: se admite, sin traslado');

-- 5. Regresión A9/B4: la entrega en un trabajo no borra la custodia de otro (decisión 1) ---------------------------------
-- Datos heredados de antes de la guarda (el mismo equipo en el taller por dos trabajos): se montan con las funciones reales
-- y la guarda apagada solo para la segunda recepción.
insert into k values ('rep7', pg_temp.abrir(50, 'REP', array[pg_temp.eq(7)]));
insert into k values ('rep8', pg_temp.abrir(51, 'REP', array[pg_temp.eq(7)]));
select pg_temp.recibir(52, (pg_temp.f(pg_temp.v('rep7'), pg_temp.eq(7))).id);
reset role;
alter table public.trabajo_equipos disable trigger trabajo_equipos_guarda_custodia;
set local role authenticated;
select pg_temp.recibir(53, (pg_temp.f(pg_temp.v('rep8'), pg_temp.eq(7))).id);
reset role;
alter table public.trabajo_equipos enable trigger trabajo_equipos_guarda_custodia;
set local role authenticated;
select lives_ok($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(54), (pg_temp.f(pg_temp.v('rep8'), pg_temp.eq(7))).id, current_date) $$,
  '56. lo ya duplicado no bloquea terminar en uno de los dos…');
select is(public.fn_trabajo_entregar(pg_temp.c(55), pg_temp.v('rep8'), current_date), 1, '57. …ni entregar');
select is(pg_temp.ubic(pg_temp.eq(7)), row('EN_TALLER'::text, pg_temp.v('rep7'), 2)::record,
  '58. la entrega en un trabajo NO borra la custodia del otro: Equipos lo sigue viendo en el taller por la primera REP');

-- 6. Baja (#576) de un equipo en el taller sin reparar (decisión 4) ------------------------------------------------------
insert into k values ('rep9', pg_temp.abrir(56, 'REP', array[pg_temp.eq(8)]));
select pg_temp.recibir(57, (pg_temp.f(pg_temp.v('rep9'), pg_temp.eq(8))).id);
insert into k values ('mtp9', pg_temp.abrir(58, 'MTP', array[pg_temp.eq(8)], pg_temp.v('rep9')));
select is((select array_agg(b ->> 'trabajo_id') from jsonb_array_elements(public.fn_equipo_baja_comprobar(pg_temp.eq(8)) -> 'taller_sin_reparar') b),
  array[pg_temp.v('mtp9')::text], '59. en el taller sin reparar por el MTP (no por la REP de la que salió)…');
select is(public.fn_equipo_baja_comprobar(pg_temp.eq(8)) -> 'bloqueos', '[]'::jsonb, '59b. …y no figura como bloqueo de la pantalla');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L, %L)', pg_temp.c(59), pg_temp.eq(8), 'PERDIDO_ROBADO', 'nota')),
  format('El equipo está en el taller sin reparar (T-%s): solo se da de baja con el motivo «Reciclaje / achatarrado» y una nota que diga que el cliente lo acepta', lpad(pg_temp.v('mtp9')::text, 5, '0')),
  '59c. con otro motivo: no');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', pg_temp.c(60), pg_temp.eq(8), 'RECICLAJE')),
  format('El equipo está en el taller sin reparar (T-%s): solo se da de baja con el motivo «Reciclaje / achatarrado» y una nota que diga que el cliente lo acepta', lpad(pg_temp.v('mtp9')::text, 5, '0')),
  '59d. reciclaje sin la nota del cliente: no');
select lives_ok(format('select public.fn_equipo_baja(%L, %s, %L, %L)', pg_temp.c(61), pg_temp.eq(8), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)'),
  '59e. reciclaje con la nota del cliente: sí');
select is(((pg_temp.prog(pg_temp.v('mtp9'))).bajas_sin_reparar, (pg_temp.prog(pg_temp.v('mtp9'))).cerrable_sin_resultado,
           (pg_temp.prog(pg_temp.v('mtp9'))).motivo_no_cerrable),
  (1, true, null::text), '59f. el MTP queda resuelto: no hay que entregarlo ni registrar resultado');
select pg_temp.como('a3');
select is(pg_temp.intentar(format($q$ select public.fn_movil_enviar(%L, 'trabajo_equipo_terminar', jsonb_build_object('trabajo_equipo_id', %s, 'fecha', current_date), now() - interval '1 hour') $q$,
            pg_temp.c(67), (pg_temp.f(pg_temp.v('mtp9'), pg_temp.eq(8))).id)),
  'El equipo se dio de baja en el taller sin reparar (reciclaje): en este trabajo ya no se anota nada más',
  '59f2. lo que llegue tarde por la cola sobre el equipo reciclado se rechaza (no se «repara» un equipo de baja)');
select pg_temp.como('a1');
select lives_ok(format('select public.fn_trabajo_cerrar(%L, %s, null)', pg_temp.c(62), pg_temp.v('mtp9')), '59g. y se cierra');
select is(pg_temp.ev(pg_temp.c(62)) ->> 'resultado', 'BAJA_SIN_REPARAR', '59h. como «dado de baja sin reparar», sin servicio');
-- Un equipo YA reparado (terminado) no entra en esta regla: hay que entregarlo.
insert into k values ('rep10', pg_temp.abrir(63, 'REP', array[pg_temp.eq(9)]));
select pg_temp.recibir(64, (pg_temp.f(pg_temp.v('rep10'), pg_temp.eq(9))).id);
select public.fn_trabajo_equipo_terminar(pg_temp.c(65), (pg_temp.f(pg_temp.v('rep10'), pg_temp.eq(9))).id, current_date);
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L, %L)', pg_temp.c(66), pg_temp.eq(9), 'RECICLAJE', 'nota')),
  format('El equipo tiene trabajo pendiente en T-%s (Reparación): ciérralo o entrégalo antes de darlo de baja', lpad(pg_temp.v('rep10')::text, 5, '0')),
  '59i. reparado y por entregar: la baja sigue bloqueada');

-- Una baja antigua SIN motivo no cuenta como resuelta (P1 de Codex sobre dc13c47).
insert into k values ('rep11', pg_temp.abrir(70, 'REP', array[pg_temp.eq(10), pg_temp.eq(11)]));
select pg_temp.recibir(71, (pg_temp.f(pg_temp.v('rep11'), pg_temp.eq(10))).id);
select pg_temp.recibir(72, (pg_temp.f(pg_temp.v('rep11'), pg_temp.eq(11))).id);
insert into k values ('mtp11', pg_temp.abrir(73, 'MTP', array[pg_temp.eq(11)], pg_temp.v('rep11')));
reset role;
update public.equipos set activo = false where id = pg_temp.eq(10);   -- dato heredado: baja simple de antes, sin motivo
select pg_temp.como('a1');
select is(((pg_temp.prog(pg_temp.v('rep11'))).cerrable_sin_resultado, (pg_temp.prog(pg_temp.v('rep11'))).motivo_no_cerrable),
  (false, 'Falta registrar el resultado REALIZADO'::text), '59j. con otro equipo de baja SIN motivo en el taller, la REP no se cierra sin resultado');
-- Un destino que ya tiene su REALIZADO no recibe un equipo pendiente (P1 de Codex sobre dc13c47).
insert into k values ('rep12', pg_temp.abrir(74, 'REP', array[pg_temp.eq(12)]));
select pg_temp.recibir(75, (pg_temp.f(pg_temp.v('rep12'), pg_temp.eq(12))).id);
insert into k values ('mtp13', pg_temp.abrir(76, 'MTP', array[pg_temp.eq(13)]));
select pg_temp.recibir(77, (pg_temp.f(pg_temp.v('mtp13'), pg_temp.eq(13))).id);
select public.fn_trabajo_equipo_terminar(pg_temp.c(78), (pg_temp.f(pg_temp.v('mtp13'), pg_temp.eq(13))).id, current_date);
select public.fn_trabajo_registrar_resultado(pg_temp.c(79), pg_temp.v('mtp13'), current_date);
select is(pg_temp.intentar(format('select public.fn_trabajo_trasladar(%L, %s, %s, array[%s])', pg_temp.c(80), pg_temp.v('rep12'), pg_temp.v('mtp13'), pg_temp.eq(12))),
  format('El trabajo T-%s ya tiene su servicio realizado y el traslado lo dejaría incorrecto: rectifica antes ese servicio (con motivo) y vuelve a registrar el resultado cuando esté completo', lpad(pg_temp.v('mtp13')::text, 5, '0')),
  '59k. un destino con su REALIZADO vigente: no');
-- Solo los tipos que se cierran con fn_trabajo_cerrar se cierran sin resultado; una INC se sigue terminando a su manera.
insert into k values ('inc14', pg_temp.abrir(81, 'INC', array[pg_temp.eq(14)]));
select pg_temp.recibir(82, (pg_temp.f(pg_temp.v('inc14'), pg_temp.eq(14))).id);
-- Decisión 6 (22/12, 10:18): de una INC a una REP SÍ se traslada (el técnico se llevó el equipo en la visita de la incidencia).
-- Abrir la REP enlazada con el equipo en el taller por la INC lo traslada en la misma operación.
insert into k values ('rep14', pg_temp.abrir(83, 'REP', array[pg_temp.eq(14)], pg_temp.v('inc14')));
select is(((pg_temp.f(pg_temp.v('rep14'), pg_temp.eq(14))).situacion, (select situacion from public.trabajo_equipos where trabajo_id = pg_temp.v('inc14') and equipo_id = pg_temp.eq(14))),
  ('EN_TALLER'::text, 'TRASLADADO'::text), '59l. INC → REP (abrir con origen): permitido; el equipo pasa a la REP en el taller');
reset role;
select is(((pg_temp.f(pg_temp.v('rep14'), pg_temp.eq(14))).traslado_de, (select trabajo_origen_id from public.trabajos where id = pg_temp.v('rep14'))),
  ((select id from public.trabajo_equipos where trabajo_id = pg_temp.v('inc14') and equipo_id = pg_temp.eq(14)), pg_temp.v('inc14')),
  '59m. la REP queda enlazada a la INC y su fila viene de la de la INC');
select pg_temp.como('a1');
set local role authenticated;
-- La INC de origen se termina como «Pasa a otro trabajo»: el equipo trasladado no queda «por entregar» ni bloquea el cierre.
select lives_ok($$ select public.fn_trabajo_terminar(pg_temp.c(84), pg_temp.v('inc14'), 'Se lleva al taller para repararlo (ficticio)', 'PASA_A_OTRO') $$,
  '59m2. la INC se termina como «Pasa a otro trabajo» con su equipo trasladado (no queda por entregar)');
reset role;
select is(((select estado from public.trabajos where id = pg_temp.v('inc14')), (select resuelto from public.trabajo_terminados where trabajo_id = pg_temp.v('inc14')),
           (select count(*)::int from public.servicios where trabajo_id = pg_temp.v('inc14')), (pg_temp.f(pg_temp.v('rep14'), pg_temp.eq(14))).situacion),
  ('CERRADO'::text, 'PASA_A_OTRO'::text, 0, 'EN_TALLER'::text), '59m3. INC cerrada como PASA_A_OTRO, sin servicio; el equipo sigue en el taller por la REP');
select is(pg_temp.intentar(format('select public.fn_pedidos_contenido(array[%s]::bigint[], current_date)', pg_temp.v('inc14'))),
  format('El trabajo %s no lleva pedido: solo mantenimiento, reparación, instalación, desinstalación, presupuesto aceptado y asistencia remota con cargo', pg_temp.v('inc14')),
  '59m4. la INC no lleva pedido');
select pg_temp.como('a1');
set local role authenticated;

-- Reparación mixta: un equipo pasa sin reparar, el otro se repara. El pedido cuenta solo el reparado (P1 de Codex sobre 35e1065).
insert into k values ('rep15', pg_temp.abrir(85, 'REP', array[pg_temp.eq(15), pg_temp.eq(16)]));
select pg_temp.recibir(86, (pg_temp.f(pg_temp.v('rep15'), pg_temp.eq(15))).id);
select pg_temp.recibir(87, (pg_temp.f(pg_temp.v('rep15'), pg_temp.eq(16))).id);
insert into k values ('mtp15', pg_temp.abrir(88, 'MTP', array[pg_temp.eq(15)], pg_temp.v('rep15')));
select public.fn_trabajo_equipo_terminar(pg_temp.c(89), (pg_temp.f(pg_temp.v('rep15'), pg_temp.eq(16))).id, current_date);
select lives_ok(format('select public.fn_trabajo_registrar_resultado(%L, %s, current_date)', pg_temp.c(90), pg_temp.v('rep15')),
  '59n. la REP mixta registra su REALIZADO con el equipo que sí se reparó');
reset role;
select ok(public.fn_pedidos_contenido(array[pg_temp.v('rep15')], current_date) like '%Reparación equipos de ozono%;100;0%',
  '59o. y el pedido lleva 1 reparación, no 2 (sin el equipo que pasó sin reparar)');
select pg_temp.como('a1');

-- 8. Decisión 5 (22/12, 07:55): qué traslados se permiten ------------------------------------------------------------------
-- Permitidos: REP → MTP (pruebas 1 y 28), REP → MTO, MTO → REP, MTP → REP e INC → REP (59l, decisión 6). Rechazados: cualquier otro par.
reset role;
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-98-01', id, 12 from public.centros where numero = '98';
insert into public.plan_equipos (plan_id, equipo_id) select '9001-98-01', id from public.equipos where numero_serie in ('TR-98-17', 'TR-98-18');
select pg_temp.como('a1');
set local role authenticated;
-- REP → MTO (abrir el mantenimiento de plan con origen la REP)
insert into k values ('rep20', pg_temp.abrir(100, 'REP', array[pg_temp.eq(17)]));
select pg_temp.recibir(101, (pg_temp.f(pg_temp.v('rep20'), pg_temp.eq(17))).id);
insert into k values ('mto20', public.fn_trabajo_abrir(pg_temp.c(102), '9001-98-01', 'MTO', 'IDENTIFICADOS', null, 'ficticio',
                                                       array[pg_temp.eq(17)], null, 'OFICINA', null, pg_temp.v('rep20')));
select is(((pg_temp.f(pg_temp.v('mto20'), pg_temp.eq(17))).situacion, (select situacion from public.trabajo_equipos where trabajo_id = pg_temp.v('rep20') and equipo_id = pg_temp.eq(17))),
  ('EN_TALLER'::text, 'TRASLADADO'::text), '63. REP → MTO (abrir con origen): permitido');
-- MTO → REP (fn_trabajo_trasladar)
insert into k values ('rep21', pg_temp.abrir(103, 'REP', array[pg_temp.eq(19)]));
select is(public.fn_trabajo_trasladar(pg_temp.c(104), pg_temp.v('mto20'), pg_temp.v('rep21'), array[pg_temp.eq(17)]), pg_temp.v('rep21'),
  '64. MTO → REP (fn_trabajo_trasladar): permitido');
select is((pg_temp.f(pg_temp.v('rep21'), pg_temp.eq(17))).traslado_de, (pg_temp.f(pg_temp.v('mto20'), pg_temp.eq(17))).id,
  '65. la fila de la REP viene de la del MTO');
-- MTP → REP (abrir con origen)
insert into k values ('mtp22', pg_temp.abrir(105, 'MTP', array[pg_temp.eq(20)]));
select pg_temp.recibir(106, (pg_temp.f(pg_temp.v('mtp22'), pg_temp.eq(20))).id);
insert into k values ('rep22', pg_temp.abrir(107, 'REP', array[pg_temp.eq(20)], pg_temp.v('mtp22')));
select is(((pg_temp.f(pg_temp.v('rep22'), pg_temp.eq(20))).situacion, (select situacion from public.trabajo_equipos where trabajo_id = pg_temp.v('mtp22') and equipo_id = pg_temp.eq(20))),
  ('EN_TALLER'::text, 'TRASLADADO'::text), '66. MTP → REP (abrir con origen): permitido');
-- MTP → REP también por fn_trabajo_trasladar
insert into k values ('mtp23', pg_temp.abrir(108, 'MTP', array[pg_temp.eq(25)]));
select pg_temp.recibir(109, (pg_temp.f(pg_temp.v('mtp23'), pg_temp.eq(25))).id);
select is(public.fn_trabajo_trasladar(pg_temp.c(110), pg_temp.v('mtp23'), pg_temp.v('rep21'), array[pg_temp.eq(25)]), pg_temp.v('rep21'),
  '67. MTP → REP (fn_trabajo_trasladar): permitido');

-- Rechazados
insert into k values ('rep24', pg_temp.abrir(111, 'REP', array[pg_temp.eq(21)]));
select pg_temp.recibir(112, (pg_temp.f(pg_temp.v('rep24'), pg_temp.eq(21))).id);
insert into k values ('rep25', pg_temp.abrir(113, 'REP', array[pg_temp.eq(22)]));
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(114), pg_temp.v('rep24'), pg_temp.v('rep25'), array[pg_temp.eq(21)]) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de reparación (T-%s) a reparación no se puede',
         lpad(pg_temp.v('rep24')::text, 5, '0')),
  '68. REP → REP (fn_trabajo_trasladar): rechazo');
select is(pg_temp.intentar($$ select pg_temp.abrir(115, 'DIA', array[pg_temp.eq(21)], pg_temp.v('rep24')) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de reparación (T-%s) a diagnóstico no se puede',
         lpad(pg_temp.v('rep24')::text, 5, '0')),
  '69. REP → DIA (abrir con origen): rechazo');
reset role;
select is(((pg_temp.f(pg_temp.v('rep24'), pg_temp.eq(21))).situacion, (pg_temp.f(pg_temp.v('rep25'), pg_temp.eq(21))).id,
           (select count(*)::int from public.trabajos where trabajo_origen_id = pg_temp.v('rep24'))),
  ('EN_TALLER'::text, null::bigint, 0), '70. tras los rechazos el equipo sigue en la REP de origen y no se crea nada');
select pg_temp.como('a1');
set local role authenticated;
insert into k values ('mtp26', pg_temp.abrir(116, 'MTP', array[pg_temp.eq(18)]));
select pg_temp.recibir(117, (pg_temp.f(pg_temp.v('mtp26'), pg_temp.eq(18))).id);
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(118), pg_temp.v('mtp26'), pg_temp.v('mto20'), array[pg_temp.eq(18)]) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de mantenimiento puntual (T-%s) a mantenimiento no se puede',
         lpad(pg_temp.v('mtp26')::text, 5, '0')),
  '71. MTP → MTO (fn_trabajo_trasladar): rechazo');
select is(pg_temp.intentar($$ select pg_temp.abrir(119, 'MTP', array[pg_temp.eq(18)], pg_temp.v('mtp26')) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de mantenimiento puntual (T-%s) a mantenimiento puntual no se puede',
         lpad(pg_temp.v('mtp26')::text, 5, '0')),
  '72. MTP → MTP (abrir con origen): rechazo');
insert into k values ('dia27', pg_temp.abrir(120, 'DIA', array[pg_temp.eq(23)]));
select pg_temp.recibir(121, (pg_temp.f(pg_temp.v('dia27'), pg_temp.eq(23))).id);
insert into k values ('mtp27', pg_temp.abrir(122, 'MTP', array[pg_temp.eq(24)]));
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(123), pg_temp.v('dia27'), pg_temp.v('mtp27'), array[pg_temp.eq(23)]) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de diagnóstico (T-%s) a mantenimiento puntual no se puede',
         lpad(pg_temp.v('dia27')::text, 5, '0')),
  '73. DIA → MTP (fn_trabajo_trasladar): rechazo');
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(124), pg_temp.v('mtp27'), pg_temp.v('dia27'), array[pg_temp.eq(24)]) $$),
  format('El equipo no está en el taller por el trabajo T-%s: no hay nada que trasladar (situación EN_CLIENTE)', lpad(pg_temp.v('mtp27')::text, 5, '0')),
  '74. (un equipo que sigue en el cliente no se traslada, sea cual sea el par)');
select pg_temp.recibir(125, (pg_temp.f(pg_temp.v('mtp27'), pg_temp.eq(24))).id);
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(126), pg_temp.v('mtp27'), pg_temp.v('dia27'), array[pg_temp.eq(24)]) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de mantenimiento puntual (T-%s) a diagnóstico no se puede',
         lpad(pg_temp.v('mtp27')::text, 5, '0')),
  '75. MTP → DIA (fn_trabajo_trasladar): rechazo');
-- De una INC solo a una REP: a un mantenimiento, no.
insert into k values ('inc29', pg_temp.abrir(140, 'INC', array[pg_temp.eq(31)]));
select pg_temp.recibir(141, (pg_temp.f(pg_temp.v('inc29'), pg_temp.eq(31))).id);
select is(pg_temp.intentar($$ select public.fn_trabajo_trasladar(pg_temp.c(142), pg_temp.v('inc29'), pg_temp.v('mtp27'), array[pg_temp.eq(31)]) $$),
  format('Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de incidencia (T-%s) a mantenimiento puntual no se puede',
         lpad(pg_temp.v('inc29')::text, 5, '0')),
  '75b. INC → MTP (fn_trabajo_trasladar): rechazo');
-- Enlazar sin traslado (origen abierto con el equipo aún en el cliente) se sigue admitiendo, sea cual sea el par.
insert into k values ('inc28', pg_temp.abrir(127, 'INC', array[pg_temp.eq(26)]));
select lives_ok($$ select pg_temp.abrir(128, 'REP', array[pg_temp.eq(26)], pg_temp.v('inc28')) $$,
  '76. INC → REP enlazada con el equipo en el cliente: se admite (no hay traslado)');

-- 9. Ficheros de pedidos ya generados: el traslado y la baja sin reparar avisan (P1 de Codex sobre 280285b) ------------
-- (los ficheros se montan a mano con una hora antes, ficticios: dentro de la transacción now() no avanza)
insert into k values ('rep30', pg_temp.abrir(130, 'REP', array[pg_temp.eq(27)]));
select pg_temp.recibir(131, (pg_temp.f(pg_temp.v('rep30'), pg_temp.eq(27))).id);
insert into k values ('mtp31', pg_temp.abrir(132, 'MTP', array[pg_temp.eq(28)]));
select pg_temp.recibir(133, (pg_temp.f(pg_temp.v('mtp31'), pg_temp.eq(28))).id);
insert into k values ('rep31', pg_temp.abrir(134, 'REP', array[pg_temp.eq(29)]));
insert into k values ('rep32', pg_temp.abrir(135, 'REP', array[pg_temp.eq(30)]));
select pg_temp.recibir(136, (pg_temp.f(pg_temp.v('rep32'), pg_temp.eq(30))).id);
reset role;
insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids, generado_en) values
  ('PEDIDOS_FICTICIO_9001_A.TXT', array[pg_temp.v('rep30')], now() - interval '1 hour'),
  ('PEDIDOS_FICTICIO_9001_B.TXT', array[pg_temp.v('mtp31'), pg_temp.v('rep31')], now() - interval '1 hour'),
  ('PEDIDOS_FICTICIO_9001_C.TXT', array[pg_temp.v('rep32')], now() - interval '1 hour');
select pg_temp.como('a1');
set local role authenticated;
insert into k values ('mtp30', pg_temp.abrir(137, 'MTP', array[pg_temp.eq(27)], pg_temp.v('rep30')));
select is((select array_agg(format('%s/%s/%s', trabajo_id, cambio, accion)) from public.v_pedidos_afectados where nombre_fichero = 'PEDIDOS_FICTICIO_9001_A.TXT'),
  array[format('%s/TRASLADO DE EQUIPOS/REGENERAR', pg_temp.v('rep30'))],
  '77. abrir con traslado: el fichero ya generado con la REP de origen pide regenerarse');
select public.fn_trabajo_trasladar(pg_temp.c(138), pg_temp.v('mtp31'), pg_temp.v('rep31'), array[pg_temp.eq(28)]);
select is((select array_agg(trabajo_id order by trabajo_id) from public.v_pedidos_afectados
            where nombre_fichero = 'PEDIDOS_FICTICIO_9001_B.TXT' and cambio = 'TRASLADO DE EQUIPOS'),
  array[least(pg_temp.v('mtp31'), pg_temp.v('rep31')), greatest(pg_temp.v('mtp31'), pg_temp.v('rep31'))],
  '78. fn_trabajo_trasladar: avisa por el origen y por el destino');
select public.fn_equipo_baja(pg_temp.c(139), pg_temp.eq(30), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)');
select is((select array_agg(format('%s/%s', trabajo_id, cambio)) from public.v_pedidos_afectados where nombre_fichero = 'PEDIDOS_FICTICIO_9001_C.TXT'),
  array[format('%s/BAJA SIN REPARAR', pg_temp.v('rep32'))],
  '79. la baja en el taller sin reparar también avisa del fichero de la REP');

-- 10. Volver a dar de alta un equipo reciclado sin reparar (P1 de Codex sobre 93da3a7) ----------------------------------
-- Un mantenimiento de dos equipos termina uno y recicla el otro; su REALIZADO cuenta con esa baja.
reset role;
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 98', 'TR-98-' || n from public.centros c, generate_series(32, 37) n where c.numero = '98';
select pg_temp.como('a1');
set local role authenticated;
insert into k values ('mtp40', pg_temp.abrir(150, 'MTP', array[pg_temp.eq(32), pg_temp.eq(33)]));
select pg_temp.recibir(151, (pg_temp.f(pg_temp.v('mtp40'), pg_temp.eq(32))).id);
select pg_temp.recibir(152, (pg_temp.f(pg_temp.v('mtp40'), pg_temp.eq(33))).id);
select public.fn_trabajo_equipo_terminar(pg_temp.c(153), (pg_temp.f(pg_temp.v('mtp40'), pg_temp.eq(32))).id, current_date);
select public.fn_equipo_baja(pg_temp.c(154), pg_temp.eq(33), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)');
select pg_temp.como('a2');
select is(pg_temp.intentar(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(155), pg_temp.eq(33), 'Prueba ficticia')),
  format('El equipo se dio de baja sin reparar (reciclaje) en el trabajo T-%s, que sigue abierto y cuenta con esa baja: cierra primero ese trabajo y después vuelve a darlo de alta',
         lpad(pg_temp.v('mtp40')::text, 5, '0')),
  '80. con el trabajo abierto: no se vuelve a dar de alta');
select pg_temp.como('a1');
select lives_ok(format('select public.fn_trabajo_registrar_resultado(%L, %s, current_date)', pg_temp.c(156), pg_temp.v('mtp40')),
  '81. REALIZADO con alcance efectivo de uno');
select is(public.fn_trabajo_entregar(pg_temp.c(157), pg_temp.v('mtp40'), current_date), 1, '82. se entrega el equipo terminado…');
select lives_ok(format('select public.fn_trabajo_cerrar(%L, %s, null)', pg_temp.c(158), pg_temp.v('mtp40')), '83. …y se cierra');
select pg_temp.como('a2');
-- P1 del revisor sobre 58644a3: la resolución es histórica (marca de la fila), así que con el trabajo cerrado se admite y el
-- REALIZADO no cambia (caso de Codex sobre 93da3a7: el servicio sigue completo con alcance efectivo de uno).
select lives_ok(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(159), pg_temp.eq(33), 'Prueba ficticia'),
  '84. cerrado con su REALIZADO vigente: se vuelve a dar de alta (la baja sin reparar queda en la fila)');
select is(((select activo from public.equipos where id = pg_temp.eq(33)), (pg_temp.prog(pg_temp.v('mtp40'))).completo,
           (pg_temp.prog(pg_temp.v('mtp40'))).bajas_sin_reparar, (pg_temp.prog(pg_temp.v('mtp40'))).pendientes,
           (select count(*)::int from public.servicios where trabajo_id = pg_temp.v('mtp40') and resultado = 'REALIZADO' and not anulado)),
  (true, true, 1, 0, 1), '85. el equipo vuelve a estar activo y el trabajo sigue completo, con su baja sin reparar y su REALIZADO vigente');
-- Sin servicio afectado sí: el MTP de la sección 6 se cerró «dado de baja sin reparar», sin servicio; y un equipo de baja que
-- no está en ningún trabajo.
select lives_ok(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(160), pg_temp.eq(8), 'Prueba ficticia'),
  '86. trabajo cerrado sin servicio: se vuelve a dar de alta');
select pg_temp.como('a1');
select public.fn_equipo_baja(pg_temp.c(161), pg_temp.eq(34), 'RECICLAJE', 'Baja ficticia');
select pg_temp.como('a2');
select lives_ok(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(162), pg_temp.eq(34), 'Prueba ficticia'),
  '87. sin trabajos: se vuelve a dar de alta');
select is((select array_agg(activo order by numero_serie) from public.equipos where id in (pg_temp.eq(8), pg_temp.eq(34))),
  array[true, true], '88. los dos quedan activos');
select is(((pg_temp.prog(pg_temp.v('mtp9'))).bajas_sin_reparar, (pg_temp.prog(pg_temp.v('mtp9'))).cerrable_sin_resultado),
  (1, true), '88b. el MTP cerrado «dado de baja sin reparar» sigue así con el equipo otra vez activo');
select pg_temp.como('a1');

-- 11. P1 del revisor sobre 58644a3: la resolución «dado de baja sin reparar» no depende del estado actual del equipo -------
-- Recorrido del revisor (9001): REP → recibir → reciclar → cerrar sin servicio → volver a dar de alta → sigue cerrada sin
-- resultado y no lleva pedido.
set local role authenticated;
insert into k values ('rep50', pg_temp.abrir(170, 'REP', array[pg_temp.eq(35)]));
insert into k values ('frep50', (pg_temp.f(pg_temp.v('rep50'), pg_temp.eq(35))).id);
select pg_temp.recibir(171, pg_temp.v('frep50'));
select public.fn_equipo_baja(pg_temp.c(172), pg_temp.eq(35), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)');
reset role;
select is(((select baja_sin_reparar_motivo from public.trabajo_equipos where id = pg_temp.v('frep50')),
           (select baja_sin_reparar_en is not null from public.trabajo_equipos where id = pg_temp.v('frep50'))),
  ('RECICLAJE'::text, true), '89. la baja deja la fila marcada «dado de baja sin reparar», con fecha y motivo');
select pg_temp.como('a1');
set local role authenticated;
select lives_ok(format('select public.fn_trabajo_cerrar(%L, %s, null)', pg_temp.c(173), pg_temp.v('rep50')), '90. la REP se cierra sin servicio');
select is(pg_temp.ev(pg_temp.c(173)) -> 'equipos_dados_de_baja', jsonb_build_array(pg_temp.eq(35)), '91. el cierre dice qué equipo se dio de baja sin reparar');
select pg_temp.como('a2');
select lives_ok(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(174), pg_temp.eq(35), 'Prueba ficticia'),
  '92. se vuelve a dar de alta el equipo');
reset role;
select is(((select activo from public.equipos where id = pg_temp.eq(35)), (select estado from public.trabajos where id = pg_temp.v('rep50')),
           (select count(*)::int from public.servicios where trabajo_id = pg_temp.v('rep50'))),
  (true, 'CERRADO'::text, 0), '93. el equipo está activo; la REP sigue cerrada y sin servicio');
select is(((pg_temp.prog(pg_temp.v('rep50'))).cerrable_sin_resultado, (pg_temp.prog(pg_temp.v('rep50'))).bajas_sin_reparar,
           (pg_temp.prog(pg_temp.v('rep50'))).completo, (pg_temp.prog(pg_temp.v('rep50'))).pendientes),
  (true, 1, false, 0), '94. progreso: sigue «dado de baja sin reparar», sin resultado y sin nada pendiente');
select is(pg_temp.intentar(format('select public.fn_pedidos_contenido(array[%s]::bigint[], current_date)', pg_temp.v('rep50'))),
  format('El trabajo %s se cierra sin reparar nada (sus equipos pasaron a otro trabajo o se dieron de baja): no lleva pedido', pg_temp.v('rep50')),
  '95. y sigue sin poder generar pedido');
select is(pg_temp.codigo($$ update public.trabajo_equipos set baja_sin_reparar_en = null, baja_sin_reparar_motivo = null where id = pg_temp.v('frep50') $$),
  'P0001', '96. la marca no se quita (ni siquiera a mano)');
select pg_temp.como('a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_rectificar(%L, %L, %s, %L, %L)', pg_temp.c(175), 'trabajo_equipos', pg_temp.v('frep50'), 'prueba', 'EN_CLIENTE')),
  'El equipo se dio de baja en el taller sin reparar (reciclaje): en este trabajo ya no se anota nada más',
  '97. ni se rectifica después la fila resuelta (oficina)');

-- Reparación mixta: un equipo reparado y otro reciclado en la misma REP. El pedido cubre solo el reparado, antes y después de
-- volver a dar de alta el reciclado.
insert into k values ('rep51', pg_temp.abrir(180, 'REP', array[pg_temp.eq(36), pg_temp.eq(37)]));
select pg_temp.recibir(181, (pg_temp.f(pg_temp.v('rep51'), pg_temp.eq(36))).id);
select pg_temp.recibir(182, (pg_temp.f(pg_temp.v('rep51'), pg_temp.eq(37))).id);
select public.fn_trabajo_equipo_terminar(pg_temp.c(183), (pg_temp.f(pg_temp.v('rep51'), pg_temp.eq(36))).id, current_date);
select public.fn_equipo_baja(pg_temp.c(184), pg_temp.eq(37), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)');
select lives_ok(format('select public.fn_trabajo_registrar_resultado(%L, %s, current_date)', pg_temp.c(185), pg_temp.v('rep51')),
  '98. la REP mixta registra su REALIZADO con el equipo reparado');
reset role;
select ok(public.fn_pedidos_contenido(array[pg_temp.v('rep51')], current_date) like '%Reparación equipos de ozono%;100;0%',
  '99. antes de volver a dar de alta: el pedido lleva 1 reparación (sin el reciclado)');
select pg_temp.como('a2');
select is(pg_temp.intentar(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(186), pg_temp.eq(37), 'Prueba ficticia')),
  format('El equipo se dio de baja sin reparar (reciclaje) en el trabajo T-%s, que sigue abierto y cuenta con esa baja: cierra primero ese trabajo y después vuelve a darlo de alta',
         lpad(pg_temp.v('rep51')::text, 5, '0')),
  '100. con la REP abierta, no se vuelve a dar de alta');
select pg_temp.como('a1');
select is(public.fn_trabajo_entregar(pg_temp.c(187), pg_temp.v('rep51'), current_date), 1, '101. se entrega solo el reparado…');
select lives_ok(format('select public.fn_trabajo_cerrar(%L, %s, null)', pg_temp.c(188), pg_temp.v('rep51')), '102. …y se cierra');
select pg_temp.como('a2');
select lives_ok(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', pg_temp.c(189), pg_temp.eq(37), 'Prueba ficticia'),
  '103. cerrada: se vuelve a dar de alta el reciclado');
reset role;
select ok(public.fn_pedidos_contenido(array[pg_temp.v('rep51')], current_date) like '%Reparación equipos de ozono%;100;0%',
  '104. después de volver a darlo de alta: el pedido sigue llevando 1 reparación');
select is(((pg_temp.prog(pg_temp.v('rep51'))).completo, (pg_temp.prog(pg_temp.v('rep51'))).terminados,
           (pg_temp.prog(pg_temp.v('rep51'))).bajas_sin_reparar, (pg_temp.prog(pg_temp.v('rep51'))).cerrable_sin_resultado),
  (true, 1, 1, false), '105. y el progreso no cambia: completo, un reparado, una baja sin reparar');
select pg_temp.como('a1');

-- 7. Esquema y permisos --------------------------------------------------------------------------------------------------
reset role;
select throws_ok($$ update public.trabajo_equipos set situacion = 'TRASLADADO' where id = pg_temp.v('fmtp1') $$, '23514', null,
  '60. TRASLADADO exige la fila destino');
select ok(not has_function_privilege('authenticated', 'public.fn_trabajo_traslado_fila(bigint, bigint, uuid, boolean)', 'execute')
          and not has_function_privilege('authenticated', 'public.fn_equipo_baja_en_taller(bigint)', 'execute'),
  '61. la función interna del traslado no se ejecuta a mano');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_trasladar(uuid, bigint, bigint, bigint[], uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_trabajo_trasladar(uuid, bigint, bigint, bigint[], uuid, text)', 'execute'),
  '62. fn_trabajo_trasladar: authenticated sí, anon no');

select * from finish();
rollback;
