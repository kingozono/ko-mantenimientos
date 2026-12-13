-- Cambios en una ruta en marcha (#297): integridad, roles y cola del móvil. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000052a1'), ('00000000-0000-0000-0000-0000000052a2'),
  ('00000000-0000-0000-0000-0000000052a3'), ('00000000-0000-0000-0000-0000000052a4');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000052a1', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-0000000052a2', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000000052a3', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-0000000052a4', 'Otro técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 5) n;

create temp table k (n text primary key, v bigint);
grant select on k to authenticated;
insert into k select 't' || g.i, public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000005200' || g.i)::uuid, '9001-01-0' || g.i,
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000052a2') from generate_series(1, 5) g(i);
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a3', 'CONFIRMADA');
insert into k select 's', id from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
select (select k.v from k where k.n = 's'), '9001-01-0' || g.i, (select k.v from k where k.n = 't' || g.i), g.i, 'RECOGIDA', 'CONFIRMADA'
from generate_series(1, 5) g(i);
insert into k select 'p' || p.orden, p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's');
-- La parada 1 ya se ha empezado: su recogida está registrada.
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052011', (select v from k where n = 't1'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
-- Pedido del trabajo de la parada 3 (para comprobar que un cambio de hora no lo toca).
insert into public.pedido_lineas (trabajo_id, referencia, descripcion, cantidad_centesimas, pvp_centimos)
values ((select v from k where n = 't3'), 'ART-1', 'Servicio ficticio', 100, 1000);

-- ===== Segunda salida (P1 del dictamen): una parada REALIZADA entre tres pendientes =====
-- q2 se completa de verdad: recogida, último equipo terminado y resultado registrado (servicio realizado).
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-' || lpad((5 + n)::text, 2, '0'), id, 12 from public.centros cross join generate_series(1, 4) n;
insert into k select 'u' || g.i, public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000005270' || g.i)::uuid, '9001-01-' || lpad((5 + g.i)::text, 2, '0'),
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000052a2') from generate_series(1, 4) g(i);
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a3', 'CONFIRMADA');
insert into k select 's2', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
select (select k.v from k where k.n = 's2'), '9001-01-' || lpad((5 + g.i)::text, 2, '0'), (select k.v from k where k.n = 'u' || g.i), g.i * 10, 'RECOGIDA', 'CONFIRMADA'
from generate_series(1, 4) g(i);
insert into k select 'q' || (p.orden / 10), p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's2');
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052611', (select v from k where n = 'u2'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000052612',
  (select te.id from public.trabajo_equipos te where te.trabajo_id = (select v from k where n = 'u2')), (now() at time zone 'Europe/Madrid')::date,
  null, '00000000-0000-0000-0000-0000000052a2');
select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-000000052613', (select v from k where n = 'u2'),
  (now() at time zone 'Europe/Madrid')::date, true, null, null, '00000000-0000-0000-0000-0000000052a2');
create function pg_temp.q(variadic xs int[]) returns bigint[] language sql as $$
  select array_agg((select k.v from k where k.n = 'q' || u.x) order by u.o) from unnest(xs) with ordinality u(x, o) $$;
create function pg_temp.orden2() returns text language sql as $$
  select string_agg(k.n || '@' || p.orden, ',' order by p.orden) from public.paradas p join k on k.v = p.id and k.n like 'q%'
  where p.salida_id = (select v from k where n = 's2') $$;

-- ===== Tercera salida (P1 sobre 2ee89a0): visitas añadidas desde el plan, SIN trabajo enlazado =====
-- r2: su plan tiene un trabajo en el que el técnico ya ha registrado la recogida hoy.
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-' || (9 + n), id, 12 from public.centros cross join generate_series(1, 3) n;
insert into k select 'v' || g.i, public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000005280' || g.i)::uuid, '9001-01-' || (9 + g.i),
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000052a2') from generate_series(1, 3) g(i);
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a3', 'CONFIRMADA');
insert into k select 's3', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
select (select k.v from k where k.n = 's3'), '9001-01-' || (9 + g.i), null, g.i * 10, 'RECOGIDA', 'CONFIRMADA'
from generate_series(1, 3) g(i);
insert into k select 'r' || (p.orden / 10), p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's3');
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052811', (select v from k where n = 'v2'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
create function pg_temp.r(variadic xs int[]) returns bigint[] language sql as $$
  select array_agg((select k.v from k where k.n = 'r' || u.x) order by u.o) from unnest(xs) with ordinality u(x, o) $$;

-- ===== Cuarta salida (P1 sobre 0440eec y 6bb0b91): visitas sin trabajo enlazado y trabajos cerrados del plan =====
-- x2 (plan 14): la visita YA EXISTE cuando el técnico registra la recogida de su trabajo (yc); después yc se cierra y
--     se abre OTRO trabajo del mismo plan (ye). La visita sigue fija: quedó enlazada a yc al registrar.
-- x1 (plan 13): el trabajo anterior del plan (ya) tuvo la recogida hoy y se cerró ANTES de existir la visita; hay otro
--     abierto sin empezar (yb). La visita, nueva, no hereda esa actividad: se mueve, cambia de hora y se cancela.
-- x4 (plan 14): visita NUEVA para el trabajo nuevo (ye), creada después: tampoco hereda la actividad de yc.
-- x3 (plan 15): pendiente, para poder reordenar.
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-' || (12 + n), id, 12 from public.centros cross join generate_series(1, 3) n;
insert into k select 'ya', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052901', '9001-01-13', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into k select 'yc', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052902', '9001-01-14', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into k select 'yd', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052904', '9001-01-15', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
-- Actividad del trabajo anterior del plan 13 (ya) ANTES de que exista la salida: se cierra.
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052911', (select v from k where n = 'ya'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
insert into k select 'fx', count(*) from public.eventos e where e.tipo = 'trabajo_recoger'
  and (e.datos ->> 'trabajo_id' = (select v from k where n = 'ya')::text or (e.tabla = 'trabajos' and e.registro_id = (select v from k where n = 'ya')::text));
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n = 'ya');   -- cierre ficticio (fixture)
insert into k select 'yb', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052903', '9001-01-13', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
-- La salida con x2 y x3 (sin trabajo enlazado); DESPUÉS el técnico registra la recogida de yc y se cierra.
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a3', 'CONFIRMADA');
insert into k select 's4', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
values ((select v from k where n = 's4'), '9001-01-14', null, 20, 'RECOGIDA', 'CONFIRMADA'),
       ((select v from k where n = 's4'), '9001-01-15', null, 30, 'RECOGIDA', 'CONFIRMADA');
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052912', (select v from k where n = 'yc'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n = 'yc');   -- cierre ficticio (fixture)
-- Otro trabajo del mismo plan 14, abierto el mismo día, y las visitas NUEVAS (x1 del plan 13; x4 del plan 14).
insert into k select 'ye', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052905', '9001-01-14', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
values ((select v from k where n = 's4'), '9001-01-13', null, 10, 'RECOGIDA', 'CONFIRMADA'),
       ((select v from k where n = 's4'), '9001-01-14', null, 40, 'RECOGIDA', 'CONFIRMADA');
insert into k select 'x' || (p.orden / 10), p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's4');
create function pg_temp.x(variadic xs int[]) returns bigint[] language sql as $$
  select array_agg((select k.v from k where k.n = 'x' || u.x) order by u.o) from unnest(xs) with ordinality u(x, o) $$;

-- ===== Quinta salida (P1 sobre 28ad2dd): DOS visitas activas del mismo plan, sin trabajo, antes de registrar =====
-- z1 y z2 (plan 16) existen ya en la salida (dos citas del mismo plan) cuando el técnico registra la recogida de un
-- trabajo del plan (yf). Es ambiguo de cuál de las dos es: no se enlaza ninguna por coincidencia de plan.
-- z3 (plan 17): una sola visita sin trabajo; se registra su trabajo (yg) y sí se enlaza (no ambiguo).
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-' || (15 + n), id, 12 from public.centros cross join generate_series(1, 2) n;
insert into k select 'yf', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052a01', '9001-01-16', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into k select 'yg', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052a02', '9001-01-17', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a3', 'CONFIRMADA');
insert into k select 's5', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
values ((select v from k where n = 's5'), '9001-01-16', null, 10, 'RECOGIDA', 'CONFIRMADA'),
       ((select v from k where n = 's5'), '9001-01-16', null, 20, 'RECOGIDA', 'CONFIRMADA'),
       ((select v from k where n = 's5'), '9001-01-17', null, 30, 'RECOGIDA', 'CONFIRMADA');
insert into k select 'z' || (p.orden / 10), p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's5');
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052a11', (select v from k where n = 'yf'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000052a12', (select v from k where n = 'yg'), (now() at time zone 'Europe/Madrid')::date,
  '00000000-0000-0000-0000-0000000052a3');
create function pg_temp.z(variadic xs int[]) returns bigint[] language sql as $$
  select array_agg((select k.v from k where k.n = 'z' || u.x) order by u.o) from unnest(xs) with ordinality u(x, o) $$;

create function pg_temp.como(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.p(x int) returns bigint language sql as $$ select v from k where n = 'p' || x $$;
create function pg_temp.lista(variadic xs int[]) returns bigint[] language sql as $$
  select array_agg((select k.v from k where k.n = 'p' || u.x) order by u.o) from unnest(xs) with ordinality u(x, o) $$;
create function pg_temp.orden() returns text language sql as $$
  select string_agg(k.n, ',' order by p.orden) from public.paradas p join k on k.v = p.id and k.n like 'p%'
  where p.salida_id = (select v from k where n = 's') $$;

set local role authenticated;
-- ===== Técnico: reordenar lo pendiente de su salida =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is(public.fn_salida_movibles((select v from k where n = 's')), pg_temp.lista(2, 3, 4, 5),
  'Movibles: las pendientes; la parada 1, ya empezada, no');
select lives_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052101', (select v from k where n = 's'),
  pg_temp.lista(2, 3, 4, 5), pg_temp.lista(5, 3, 2, 4)) $$, 'El técnico reordena tres pendientes (y una cuarta)');
select is(pg_temp.orden(), 'p1,p5,p3,p2,p4', 'La empezada sigue la primera; las demás en el orden nuevo');
select is((select datos from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000052101'),
  jsonb_build_object('antes', to_jsonb(pg_temp.lista(2, 3, 4, 5)), 'despues', to_jsonb(pg_temp.lista(5, 3, 2, 4))),
  'Evento con antes y después');
select is((select autor from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000052101'),
  '00000000-0000-0000-0000-0000000052a3'::uuid, 'y con el técnico como autor');
select lives_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052101', (select v from k where n = 's'),
  pg_temp.lista(2, 3, 4, 5), pg_temp.lista(5, 3, 2, 4)) $$, 'Repetir la misma operación no falla…');
select is((select count(*)::int from public.eventos where tipo = 'salida_reordenar'), 1, '…ni la repite');
select throws_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052102', (select v from k where n = 's'),
  pg_temp.lista(2, 3, 4, 5), pg_temp.lista(2, 3, 4, 5)) $$, 'P0001',
  'La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar', 'Con un orden visto antiguo no sobrescribe');
select throws_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052103', (select v from k where n = 's'),
  pg_temp.lista(5, 3, 2, 4), pg_temp.lista(5, 3, 2)) $$, 'P0001', null, 'El orden nuevo tiene que llevar todas las pendientes');
select throws_ok($$ select public.fn_parada_cambiar_hora('00000000-0000-0000-0000-000000052104', pg_temp.p(3), '11:30') $$,
  'P0001', 'Solo oficina y administración cambian o cancelan una visita', 'El técnico no cambia horas');
select pg_temp.como('00000000-0000-0000-0000-0000000052a4');
select throws_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052105', (select v from k where n = 's'),
  pg_temp.lista(5, 3, 2, 4), pg_temp.lista(4, 3, 2, 5)) $$, 'P0001', 'La salida no es tuya', 'Otro técnico no reordena la salida');

-- ===== Oficina: cambiar hora y cancelar =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a2');
select lives_ok($$ select public.fn_parada_cambiar_hora('00000000-0000-0000-0000-000000052201', pg_temp.p(3), '11:30', 'El cliente lo pide') $$,
  'La oficina cambia la hora de hoy');
select is((select cita_hora::text || ' · ' || (select count(*) from public.pedido_lineas where trabajo_id = (select v from k where n = 't3'))
           from public.paradas where id = pg_temp.p(3)), '11:30:00 · 1', 'Misma parada, nueva hora y el pedido intacto');
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052202', pg_temp.p(4), '  ') $$,
  'P0001', 'Para cancelar una visita hay que escribir el motivo', 'Cancelar exige motivo');
select lives_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052203', pg_temp.p(4), 'El cliente cierra hoy') $$,
  'La oficina cancela una visita pendiente');
select is((select cancelada_motivo || ' · ' || (cancelada_por = '00000000-0000-0000-0000-0000000052a2')::text || ' · ' ||
           (select estado from public.trabajos where id = (select v from k where n = 't4')) || ' · ' ||
           (select count(*) from public.servicios where trabajo_id = (select v from k where n = 't4'))
           from public.paradas where id = pg_temp.p(4)),
  'El cliente cierra hoy · true · ABIERTO · 0', 'Sigue visible como cancelada; el trabajo sigue abierto y sin servicio');
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052204', pg_temp.p(1), 'Prueba') $$,
  'P0001', 'La visita ya se ha empezado a registrar: no se cambia ni se cancela', 'No se cancela una visita ya empezada');

-- ===== Una cancelación no se reactiva (tampoco desde una anotación antigua del móvil) =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select throws_ok($$ select public.fn_parada_posponer('00000000-0000-0000-0000-000000052301', pg_temp.p(4), 'CENTRO_CERRADO', null) $$,
  'P0001', 'La visita está cancelada: no se puede reactivar, posponer ni cambiar', 'Posponer una cancelada, no');
select is(public.fn_salida_movibles((select v from k where n = 's')), pg_temp.lista(5, 3, 2), 'La cancelada ya no se mueve');
-- Reordenar desde la cola del móvil
select is((public.fn_movil_enviar('00000000-0000-0000-0000-000000052302', 'salida_reordenar',
  jsonb_build_object('salida_id', (select v from k where n = 's'), 'antes', to_jsonb(pg_temp.lista(5, 3, 2)), 'nuevo', to_jsonb(pg_temp.lista(2, 3, 5))),
  now()) ->> 'estado'), 'APLICADA', 'Reordenar también va por la cola del móvil');
-- ===== Una parada REALIZADA no se mueve al reordenar tres pendientes =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n = 'u2') and resultado = 'REALIZADO'), 1,
  'La parada q2 está realizada de verdad (servicio REALIZADO de su trabajo)');
select is(public.fn_salida_movibles((select v from k where n = 's2')), pg_temp.q(1, 3, 4),
  'Movibles: las tres pendientes; la realizada (q2) queda fuera');
select throws_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052621', (select v from k where n = 's2'),
  pg_temp.q(1, 2, 3, 4), pg_temp.q(2, 4, 3, 1)) $$, 'P0001', 'La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar',
  'Un orden que incluye la realizada se rechaza');
select lives_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052622', (select v from k where n = 's2'),
  pg_temp.q(1, 3, 4), pg_temp.q(4, 3, 1)) $$, 'El técnico reordena las tres pendientes');
select is(pg_temp.orden2(), 'q4@10,q2@20,q3@30,q1@40', 'La realizada conserva su puesto y su orden (20); las pendientes ocupan sus huecos');
select is(public.fn_salida_movibles((select v from k where n = 's2')), pg_temp.q(4, 3, 1), 'Tras reordenar, la realizada sigue fuera');
select pg_temp.como('00000000-0000-0000-0000-0000000052a2');
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052623', (select v from k where n = 'q2'), 'Prueba') $$,
  'P0001', 'La visita ya se ha empezado a registrar: no se cambia ni se cancela', 'La realizada tampoco se cancela ni cambia de hora');
-- ===== Visita añadida desde el plan (sin trabajo enlazado) con su trabajo ya registrado: también fija =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is((select trabajo_id from public.paradas where id = (select v from k where n = 'r2')), (select v from k where n = 'v2'),
  'La parada r2 se añadió sin trabajo enlazado y quedó enlazada al trabajo de su plan al registrar la recogida');
select is(public.fn_salida_movibles((select v from k where n = 's3')), pg_temp.r(1, 3),
  'Movibles: r1 y r3; r2 queda fuera porque el trabajo de su plan ya tiene la recogida de hoy');
select throws_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052821', (select v from k where n = 's3'),
  pg_temp.r(1, 2, 3), pg_temp.r(3, 2, 1)) $$, 'P0001', 'La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar',
  'Un orden que mueve r2 se rechaza');
select pg_temp.como('00000000-0000-0000-0000-0000000052a2');
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052822', (select v from k where n = 'r2'), 'Prueba') $$,
  'P0001', 'La visita ya se ha empezado a registrar: no se cambia ni se cancela', 'r2 tampoco se cancela');
select lives_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052823', (select v from k where n = 'r1'), 'Cierre ficticio') $$,
  'r1 (su plan sin registros) sí se cancela');
-- ===== Trabajo anterior del plan cerrado y otro abierto sin empezar: la visita nueva NO queda bloqueada =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select ok((select estado from public.trabajos where id = (select v from k where n = 'ya')) = 'CERRADO'
          and (select estado from public.trabajos where id = (select v from k where n = 'yb')) = 'ABIERTO'
          and (select v from k where n = 'fx') = 1,
  'Fixture: en el plan de x1, el trabajo anterior tuvo la recogida hoy y está cerrado; el abierto no tiene registros');
select ok((select trabajo_id from public.paradas where id = (select v from k where n = 'x2')) = (select v from k where n = 'yc')
          and (select trabajo_id is null from public.paradas where id = (select v from k where n = 'x4'))
          and (select estado from public.trabajos where id = (select v from k where n = 'ye')) = 'ABIERTO',
  'x2 quedó enlazada a su trabajo (yc) al registrar; x4, nueva, sigue sin enlazar; el plan 14 tiene otro trabajo abierto (ye)');
select is(public.fn_salida_movibles((select v from k where n = 's4')), pg_temp.x(1, 3, 4),
  'Movibles: x1 y x4 (visitas nuevas, no heredan la actividad anterior) y x3; x2 no (empezada, aunque su trabajo se cerró y hay otro abierto)');
select lives_ok($$ select public.fn_salida_reordenar('00000000-0000-0000-0000-000000052921', (select v from k where n = 's4'),
  pg_temp.x(1, 3, 4), pg_temp.x(4, 3, 1)) $$, 'x1 se reordena');
select pg_temp.como('00000000-0000-0000-0000-0000000052a2');
select lives_ok($$ select public.fn_parada_cambiar_hora('00000000-0000-0000-0000-000000052922', (select v from k where n = 'x1'), '12:00', null) $$,
  'x1 cambia de hora');
select lives_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052923', (select v from k where n = 'x1'), 'Cierre ficticio') $$,
  'x1 se cancela');
-- ===== Visita empezada cuyo trabajo ya se cerró y con otro trabajo abierto del plan: sigue protegida =====
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052924', (select v from k where n = 'x2'), 'Prueba') $$,
  'P0001', 'La visita ya se ha empezado a registrar: no se cambia ni se cancela', 'x2 (registrada, trabajo cerrado y otro abierto) no se cancela ni cambia');
select lives_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052925', (select v from k where n = 'x4'), 'Cierre ficticio') $$,
  'x4 (visita nueva del plan 14) sí se cancela: no hereda la actividad de yc');
-- ===== Dos citas activas del mismo plan existentes antes de registrar: ninguna se enlaza por coincidencia =====
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select ok((select bool_and(trabajo_id is null) from public.paradas where id in ((select v from k where n = 'z1'), (select v from k where n = 'z2'))),
  'z1 y z2 (dos visitas activas del mismo plan) siguen sin trabajo enlazado tras registrar un trabajo del plan');
select is((select trabajo_id from public.paradas where id = (select v from k where n = 'z3')), (select v from k where n = 'yg'),
  'z3 (única visita activa de su plan) sí queda enlazada a su trabajo');
select is(public.fn_salida_movibles((select v from k where n = 's5')), pg_temp.z(1, 2),
  'Movibles: z1 y z2 (ninguna queda indebidamente iniciada); z3 no (enlazada y registrada)');
select pg_temp.como('00000000-0000-0000-0000-0000000052a2');
select lives_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052a21', (select v from k where n = 'z2'), 'Cita duplicada ficticia') $$,
  'z2 se puede cancelar: no hereda el registro de otra visita');
-- ===== Sexta salida (postura B, #310): dos citas del mismo plan; la operación dice desde qué visita se hizo =====
reset role;   -- los datos ficticios se crean como propietario; las operaciones, como el técnico (abajo)
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-01-18', id, 12 from public.centros;
insert into k select 'yh', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052b01', '9001-01-18', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a3', 'CONFIRMADA');
insert into k select 's6', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
values ((select v from k where n = 's6'), '9001-01-18', null, 10, 'RECOGIDA', 'CONFIRMADA'),
       ((select v from k where n = 's6'), '9001-01-18', null, 20, 'RECOGIDA', 'CONFIRMADA');
insert into k select 'w' || (p.orden / 10), p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's6');
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000052b11', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', (select v from k where n = 'yh'), 'fecha', (now() at time zone 'Europe/Madrid')::date,
                     'parada_id', (select v from k where n = 'w2')), now(), '00000000-0000-0000-0000-0000000052a3') ->> 'estado',
  'APLICADA', '45. La recogida desde la cola, con la visita de la ruta, se aplica');
reset role;   -- comprobaciones sobre las tablas, como propietario
select is((select trabajo_id from public.paradas where id = (select v from k where n = 'w2')), (select v from k where n = 'yh'),
  '46. w2 (la visita desde la que se registró) queda enlazada a su trabajo');
select ok((select trabajo_id is null from public.paradas where id = (select v from k where n = 'w1')),
  '47. w1 (la otra cita del mismo plan) sigue sin trabajo');
select is((select datos ->> 'parada_id' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000052b11'),
  (select v from k where n = 'w2')::text, '48. El evento guarda la visita (parada_id)');
-- Segundo registro normal desde la MISMA visita (w2, ya enlazada): no enlaza la otra cita del plan (P1 sobre 66a710c).
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000052b12', 'trabajo_identificar',
  jsonb_build_object('trabajo_id', (select v from k where n = 'yh'), 'modelo', 'Generador ficticio', 'numero_serie', 'FIC-0310',
                     'parada_id', (select v from k where n = 'w2')), now(), '00000000-0000-0000-0000-0000000052a3') ->> 'estado',
  'APLICADA', '52. Segundo registro (identificar) desde la misma visita w2');
reset role;
select ok((select trabajo_id is null from public.paradas where id = (select v from k where n = 'w1')),
  '53. Tras el segundo registro desde w2, w1 sigue sin trabajo');
select is((select trabajo_id from public.paradas where id = (select v from k where n = 'w2')), (select v from k where n = 'yh'),
  '54. w2 sigue enlazada a su trabajo');
-- P1 de R13 sobre d60776a: un registro SIN visita indicada (recibir en el taller, mantenimiento en el centro, operación
-- antigua de la cola) de ese mismo trabajo, con w2 ya enlazada, no enlaza la otra cita (antes w1 era la única candidata).
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000052b13', 'trabajo_recibir',
  jsonb_build_object('trabajo_id', (select v from k where n = 'yh'),
    'trabajo_equipo_id', (select te.id from public.trabajo_equipos te where te.trabajo_id = (select v from k where n = 'yh') and not te.anulado
                           order by te.id limit 1),
    'cantidad', null, 'origen_entrada', 'CLIENTE_EN_PERSONA', 'notas', null), now(), '00000000-0000-0000-0000-0000000052a3') ->> 'estado',
  'APLICADA', '58. Un registro del mismo trabajo sin visita indicada se aplica');
reset role;
select ok((select trabajo_id is null from public.paradas where id = (select v from k where n = 'w1')),
  '59. Con w2 ya enlazada a su trabajo, w1 (la otra cita) no se enlaza: sigue libre e independiente');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000052b13'), 1,
  '60. El registro queda en el historial');
set local role authenticated;
select is(public.fn_salida_movibles((select v from k where n = 's6')), array[(select v from k where n = 'w1')],
  '49. Movibles: solo w1; w2 (registrada) queda fija');
select pg_temp.como('00000000-0000-0000-0000-0000000052a2');
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052b21', (select v from k where n = 'w2'), 'Prueba') $$,
  'P0001', 'La visita ya se ha empezado a registrar: no se cambia ni se cancela', '50. w2 (registrada) no se cancela');
select lives_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000052b22', (select v from k where n = 'w1'), 'Cita duplicada ficticia') $$,
  '51. w1 (pendiente) sí se cancela');
-- ===== Séptima salida (P1 sobre e60091b): la visita indicada es de la ruta de OTRO técnico =====
reset role;
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-01-19', id, 12 from public.centros;
insert into k select 'yo', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000052c01', '9001-01-19', 'MANTENIMIENTO', 'CANTIDAD', 1,
  null, '{}', '00000000-0000-0000-0000-0000000052a2');
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000052a4', 'CONFIRMADA');
insert into k select 's7', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
values ((select v from k where n = 's7'), '9001-01-19', null, 10, 'RECOGIDA', 'CONFIRMADA');
insert into k select 'otra1', p.id from public.paradas p where p.salida_id = (select k2.v from k k2 where k2.n = 's7');
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000052a3');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000052c11', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', (select v from k where n = 'yo'), 'fecha', (now() at time zone 'Europe/Madrid')::date,
                     'parada_id', (select v from k where n = 'otra1')), now(), '00000000-0000-0000-0000-0000000052a3') ->> 'estado',
  'APLICADA', '55. La recogida se aplica aunque indique una visita de la ruta de otro técnico');
reset role;
select ok((select trabajo_id is null from public.paradas where id = (select v from k where n = 'otra1')),
  '56. La visita de la ruta del otro técnico NO queda enlazada (ni por visita ni por plan)');
select ok((select not (datos ? 'parada_id') from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000052c11'),
  '57. El evento NO guarda la visita ajena (la referencia no autorizada se descarta)');
select * from finish();
rollback;
