-- Encargo 2A, parte 2 (decisión de administración del 21/12/2026): recepción directa en el taller como UNA operación (abrir
-- si hace falta + recibir), también por la cola del móvil, sin justificante. Funciones reales. Solo datos ficticios (9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000099a1'), ('00000000-0000-0000-0000-0000000099a3'),
  ('00000000-0000-0000-0000-0000000099a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000099a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000099a3', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000099a4', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio 9001');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('91'), ('92')) x(n)
  where codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 99', 'RD-99-' || n from public.centros c, generate_series(1, 8) n where c.numero = '91';

create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-0000-0099-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000099%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.eq(n int) returns bigint language sql security definer as
  $$ select id from public.equipos where numero_serie = 'RD-99-' || n $$;
create function pg_temp.v(p text) returns bigint language sql security definer as $$ select v from k where n = p $$;
create function pg_temp.centro(p text) returns bigint language sql security definer as $$ select id from public.centros where numero = p $$;
create function pg_temp.filas(p_t bigint) returns text language sql security definer as
  $$ select string_agg(coalesce(equipo_id::text, 'x' || cantidad) || ':' || situacion || ':' || (recibido_en is not null)::text, ',' order by id)
       from public.trabajo_equipos where trabajo_id = p_t and not anulado $$;
create function pg_temp.ev(p_clave uuid) returns jsonb language sql security definer as
  $$ select datos from public.eventos where clave_operacion = p_clave $$;
create function pg_temp.rd(p_n int, p_trabajo bigint, p_equipos bigint[], p_cantidad int, p_medio text default 'CLIENTE_EN_PERSONA')
  returns bigint language sql as
  $$ select public.fn_recepcion_directa(pg_temp.c(p_n), pg_temp.centro('91'), p_trabajo, p_equipos, p_cantidad, p_medio, 'Caja ficticia') $$;

select pg_temp.como('a1');
set local role authenticated;

-- Sin trabajo: abre la reparación y recibe, en una operación.
insert into k values ('t1', pg_temp.rd(1, null, array[pg_temp.eq(1), pg_temp.eq(2)], null));
reset role;
select is((select tipo || ':' || estado || ':' || centro_id from public.trabajos where id = pg_temp.v('t1')),
  'REPARACION:ABIERTO:' || pg_temp.centro('91'), '1. sin trabajo: abre una reparación del centro');
select is(pg_temp.filas(pg_temp.v('t1')), format('%s:EN_TALLER:true,%s:EN_TALLER:true', pg_temp.eq(1), pg_temp.eq(2)),
  '2. y los dos equipos quedan en el taller, con la marca recibido_en');
select is((pg_temp.ev(pg_temp.c(1)) ->> 'medio') || ':' || (pg_temp.ev(pg_temp.c(1)) ->> 'trabajo_nuevo') || ':' || jsonb_array_length(pg_temp.ev(pg_temp.c(1)) -> 'filas'),
  'CLIENTE_EN_PERSONA:true:2', '3. el evento dice el medio, que el trabajo es nuevo y las filas');
select is((select autor from public.eventos where clave_operacion = pg_temp.c(1)), '00000000-0000-0000-0000-0000000099a1'::uuid, '4. y quién');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recibir' and (datos ->> 'trabajo_id')::bigint = pg_temp.v('t1')), 2,
  '5. cada recepción queda como siempre (trabajo_recibir)');
select pg_temp.como('a1');
set local role authenticated;
select is(pg_temp.rd(1, null, array[pg_temp.eq(1), pg_temp.eq(2)], null), pg_temp.v('t1'), '6. reintento con la misma clave: el mismo trabajo…');
reset role;
select is((select count(*)::int from public.trabajos where centro_id = pg_temp.centro('91')), 1, '7. …sin abrir otro');
select pg_temp.como('a1');
set local role authenticated;
select is(pg_temp.intentar($$ select pg_temp.rd(1, null, array[pg_temp.eq(3)], null) $$),
  format('La clave %s ya se usó con otros datos', pg_temp.c(1)), '8. misma clave con otros datos: error');

-- Por cantidad (equipo desconocido: se identifica después) y mixto.
insert into k values ('t2', pg_temp.rd(2, null, '{}', 2));
select is(pg_temp.filas(pg_temp.v('t2')), 'x2:EN_TALLER:true', '9. por cantidad: el bloque, en el taller');
insert into k values ('t3', pg_temp.rd(3, null, array[pg_temp.eq(3)], 1, 'MENSAJERIA_CLIENTE'));
select is(pg_temp.filas(pg_temp.v('t3')), format('%s:EN_TALLER:true,x1:EN_TALLER:true', pg_temp.eq(3)), '10. mixto: el identificado y uno sin identificar');
reset role;
select is((select a.nivel_detalle || ':' || a.cantidad from public.trabajo_alcance a where a.trabajo_id = pg_temp.v('t3')), 'MIXTO:2', '11. con su alcance');
select pg_temp.como('a1');
set local role authenticated;

-- Con un trabajo que ya existe.
insert into k values ('t4', public.fn_trabajo_abrir(pg_temp.c(4), null, 'REP', 'MIXTO', 3, null, array[pg_temp.eq(4)], null, 'OFICINA', pg_temp.centro('91')));
select is(pg_temp.rd(5, pg_temp.v('t4'), array[pg_temp.eq(4)], 1), pg_temp.v('t4'), '12. con trabajo: recibe en ese trabajo…');
select is(pg_temp.filas(pg_temp.v('t4')), format('%s:EN_TALLER:true,x1:EN_CLIENTE:false,x1:EN_TALLER:true', pg_temp.eq(4)),
  '13. …el equipo y una de las dos unidades sin identificar (la otra sigue en el cliente)');
select is(pg_temp.intentar(format('select pg_temp.rd(6, %s, array[%s], null)', pg_temp.v('t4'), pg_temp.eq(5))),
  format('El equipo %s no está en el trabajo T-%s: añádelo antes', pg_temp.eq(5), lpad(pg_temp.v('t4')::text, 5, '0')), '14. un equipo que no es del trabajo: no');
select is(pg_temp.intentar(format('select pg_temp.rd(7, %s, %L::bigint[], 2)', pg_temp.v('t4'), '{}')),
  format('En el trabajo T-%s no quedan 2 equipos sin identificar por recibir', lpad(pg_temp.v('t4')::text, 5, '0')), '15. más unidades de las que quedan: no');
select is(pg_temp.intentar(format('select public.fn_recepcion_directa(%L, %s, %s, array[%s], null, %L)', pg_temp.c(8), pg_temp.centro('92'), pg_temp.v('t4'), pg_temp.eq(4), 'CLIENTE_EN_PERSONA')),
  format('El trabajo T-%s no es de ese centro', lpad(pg_temp.v('t4')::text, 5, '0')), '16. el trabajo tiene que ser del centro indicado');

-- Reglas.
select is(pg_temp.intentar($$ select pg_temp.rd(9, null, array[pg_temp.eq(1)], null) $$),
  format('El equipo está en el taller por el trabajo T-%s: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo', lpad(pg_temp.v('t1')::text, 5, '0')),
  '17. un equipo que ya está en el taller por otro trabajo: rechazo (guarda de la parte 1)');
select is(pg_temp.intentar($$ select pg_temp.rd(10, null, array[pg_temp.eq(6)], null, 'AGENCIA_NUESTRA') $$),
  'En una recepción directa el equipo lo trae el cliente o llega por su mensajería', '18. solo el cliente en persona o su mensajería');
select is(pg_temp.intentar($$ select pg_temp.rd(11, null, '{}', null) $$), 'Indica qué equipos llegan o cuántos', '19. sin equipos ni cantidad: no');

-- Cola del móvil, sin conexión: una sola operación.
select pg_temp.como('a3');
insert into k select 'm1', ((public.fn_movil_enviar(pg_temp.c(12), 'recepcion_directa',
  jsonb_build_object('centro_id', pg_temp.centro('91'), 'equipos', jsonb_build_array(pg_temp.eq(6)), 'medio', 'MENSAJERIA_CLIENTE'),
  now() - interval '2 hours')) ->> 'resultado')::bigint;
reset role;
select is(pg_temp.filas(pg_temp.v('m1')), pg_temp.eq(6) || ':EN_TALLER:true', '20. por la cola: abre y recibe en una operación (APLICADA)');
select pg_temp.como('a3');
set local role authenticated;
select is((public.fn_movil_enviar(pg_temp.c(12), 'recepcion_directa',
  jsonb_build_object('centro_id', pg_temp.centro('91'), 'equipos', jsonb_build_array(pg_temp.eq(6)), 'medio', 'MENSAJERIA_CLIENTE'),
  now() - interval '2 hours')) ->> 'estado', 'APLICADA', '21. el reenvío de la cola devuelve lo mismo…');
reset role;
select is((select count(*)::int from public.trabajos where centro_id = pg_temp.centro('91')), 5, '22. …sin abrir otro trabajo');

-- Trabajo cerrado mientras el móvil estaba sin conexión: conflicto (como el resto de operaciones de un trabajo).
select pg_temp.como('a1');
set local role authenticated;
insert into k values ('t7', public.fn_trabajo_abrir(pg_temp.c(13), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(7)], null, 'OFICINA', pg_temp.centro('91')));
select pg_temp.rd(14, pg_temp.v('t7'), array[pg_temp.eq(7)], null);
reset role;
select public.fn_trabajo_equipo_terminar(pg_temp.c(15), (select id from public.trabajo_equipos where trabajo_id = pg_temp.v('t7')), current_date);
select public.fn_trabajo_registrar_resultado(pg_temp.c(16), pg_temp.v('t7'), current_date);
select public.fn_trabajo_entregar(pg_temp.c(17), pg_temp.v('t7'), current_date);
select public.fn_trabajo_cerrar(pg_temp.c(18), pg_temp.v('t7'), null, '00000000-0000-0000-0000-0000000099a1');
select pg_temp.como('a3');
set local role authenticated;
select is((public.fn_movil_enviar(pg_temp.c(19), 'recepcion_directa',
  jsonb_build_object('trabajo_id', pg_temp.v('t7'), 'equipos', jsonb_build_array(pg_temp.eq(7)), 'medio', 'CLIENTE_EN_PERSONA'),
  now() - interval '1 day')) ->> 'estado', 'CONFLICTO', '23. con el trabajo cerrado después: CONFLICTO, no se aplica');

-- Técnico ajeno.
reset role;
select pg_temp.como('a1');
select public.fn_trabajo_asignar(pg_temp.c(20), pg_temp.v('t4'), '00000000-0000-0000-0000-0000000099a3'::uuid, '00000000-0000-0000-0000-0000000099a1'::uuid, 'OFICINA');
select pg_temp.como('a4');
set local role authenticated;
select is(pg_temp.intentar(format('select pg_temp.rd(21, %s, %L::bigint[], 1)', pg_temp.v('t4'), '{}')),
  format('El trabajo %s no es tuyo', pg_temp.v('t4')), '24. otro técnico no recibe en un trabajo ajeno');

-- Sin justificante y permisos.
reset role;
select is((select count(*)::int from public.justificantes), 0, '25. ningún justificante al cliente');
select ok(has_function_privilege('authenticated', 'public.fn_recepcion_directa(uuid, bigint, bigint, bigint[], integer, text, text, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_recepcion_directa(uuid, bigint, bigint, bigint[], integer, text, text, uuid, text)', 'execute'),
  '26. authenticated sí, anon no');
select is(public.fn_movil_trabajo('recepcion_directa', '{"centro_id": 1}'::jsonb), null::bigint, '27. la cola sin trabajo: como trabajo_abrir');

select * from finish();
rollback;
