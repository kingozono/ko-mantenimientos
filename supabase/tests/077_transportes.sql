-- Transporte de equipos (20261215170000_transportes). Pruebas propias del PR (P2-10 de R-019):
--   reintento de cada operación; misma clave con otros datos en las 4 operaciones (P2-11); técnico y anon sin ejecutar;
--   la incidencia no cambia el estado; el RECOGIDO del técnico no se absorbe; entrada en un trabajo del centro rechazada;
--   trabajo_id en los eventos de estado (P2-12); registro_id estable (P2-13).
-- Decisiones del administrador (15/12): D-T2 = B (equipo de un trabajo del centro: se abre un trabajo de reparación en taller),
--   D-T5 (portes PAGADOS/DEBIDOS, nulo permitido, sin importes), piezas sin equipo (contenido PIEZAS) y origen «Lo trae el técnico».
-- Solo datos ficticios 9001. Los dos casos simultáneos están en scripts/ensayo_concurrencia.py (E6 y E7).
begin;
create extension if not exists pgtap with schema extensions;
select plan(107);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000077a0'), ('00000000-0000-0000-0000-0000000077a1'),
  ('00000000-0000-0000-0000-0000000077a2'), ('00000000-0000-0000-0000-0000000077a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000077a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000077a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000077a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000077a3', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre)
  select c.id, v.n, 'Centro ficticio ' || v.n from public.clientes c, (values ('01'), ('02'), ('03'), ('04'), ('05')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, modalidad_sat)
  select '9001-' || c.numero || '-01', c.id, 12, 'IDENTIFICADOS', 'ACTIVO', v.m
  from public.centros c
  join (values ('01', 'MENSAJERIA'), ('02', 'RUTA_TALLER'), ('03', 'RUTA_CENTRO'), ('04', 'TALLER'), ('05', 'TALLER')) v(n, m) on v.n = c.numero;
-- T1 reparación en taller con 2 equipos en el cliente (entrada por nuestra agencia)
-- T2 mantenimiento SAT Ruta Taller con 3 terminados (devolución parcial por agencia, 2+1)
-- T3 SAT Ruta Centro (se hace en el CENTRO), 1 equipo en el cliente
-- T4 reparación SAT Taller con 1 terminado (el cliente viene en persona) · T5 (centro 01) 1 terminado: lo recoge su agencia
-- T6 reparación en taller ASIGNADA a otro técnico (a3): el técnico a2 no la ve ni ve sus transportes (RLS heredada)
insert into public.trabajos (plan_id, tipo, donde_se_hace, tecnico_id) values
  ('9001-01-01', 'REPARACION', 'TALLER', null), ('9001-02-01', 'MANTENIMIENTO', 'TALLER', null), ('9001-03-01', 'MANTENIMIENTO', 'CENTRO', null),
  ('9001-04-01', 'REPARACION', 'TALLER', null), ('9001-01-01', 'MANTENIMIENTO', 'TALLER', null),
  ('9001-05-01', 'REPARACION', 'TALLER', '00000000-0000-0000-0000-0000000077a3');
create temp table tj (n int primary key, id bigint);
insert into tj select row_number() over (order by id), id from public.trabajos;
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en)
select (select id from tj where n = v.t), v.c, v.s, v.f
from (values (1, 1, 'EN_CLIENTE', null::date), (1, 1, 'EN_CLIENTE', null), (2, 1, 'TERMINADO', current_date - 1),
  (2, 1, 'TERMINADO', current_date - 1), (2, 1, 'TERMINADO', current_date - 1), (3, 1, 'EN_CLIENTE', null),
  (4, 1, 'TERMINADO', current_date), (5, 1, 'TERMINADO', current_date), (6, 1, 'TERMINADO', current_date)) v(t, c, s, f);

-- Ayudas: sesión, claves, ejecución con resultado «ok:…»/«error:…», y un cuaderno de resultados que el rol authenticated puede escribir.
create temp table r (caso text primary key, v text);
grant all on r to authenticated, anon;
create function pg_temp.como(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000077a' || u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-000000077' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.tid(n int) returns bigint language sql security definer set search_path = '' as $$ select id from public.transportes where clave_operacion = pg_temp.k(n) $$;
create function pg_temp.tj(n int) returns bigint language sql security definer set search_path = pg_temp as $$ select id from tj where n = $1 $$;
create function pg_temp.ej(caso text, sentencia text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute sentencia into v;
    insert into r values (caso, 'ok:' || coalesce(v, ''));
  exception when others then
    insert into r values (caso, 'error:' || sqlerrm);
  end;
end $$;
create function pg_temp.sit(t int) returns text language sql as $$
  select string_agg(situacion || 'x' || cantidad, ',' order by id) from public.trabajo_equipos where trabajo_id = pg_temp.tj(t) $$;
create function pg_temp.tr(i bigint) returns text language sql as $$
  select estado || '|' || coalesce(fecha_salida::text, '-') || '|' || coalesce(fecha_llegada::text, '-') || '|' || coalesce(array_length(filas, 1), 0)
  from public.transportes where id = i $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ===== Oficina =====
select pg_temp.como('1'); set local role authenticated;

-- A. Entrada por agencia nuestra (T1)
select pg_temp.ej('a1', format($$select public.fn_transporte_prever(pg_temp.k(1), %s, 'ENTRADA', 'AGENCIA_NUESTRA', 'Agencia ficticia', 'SEG-9001-1', 2, current_date, null)$$, pg_temp.tj(1)));
select pg_temp.ej('a2', format($$select public.fn_transporte_prever(pg_temp.k(1), %s, 'ENTRADA', 'AGENCIA_NUESTRA', 'Agencia ficticia', 'SEG-9001-1', 2, current_date, null)$$, pg_temp.tj(1)));
select pg_temp.ej('a3', $$select public.fn_transporte_llegada(pg_temp.k(2), pg_temp.tid(1), current_date)$$);
select pg_temp.ej('a4', $$select public.fn_transporte_llegada(pg_temp.k(2), pg_temp.tid(1), current_date)$$);
-- misma clave con otros datos en prever, y clave de otra operación
select pg_temp.ej('a5', format($$select public.fn_transporte_prever(pg_temp.k(1), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, null, null, null)$$, pg_temp.tj(2)));
select pg_temp.ej('a6', $$select public.fn_transporte_llegada(pg_temp.k(1), pg_temp.tid(1), current_date)$$);
-- misma clave de llegada con otros datos / sobre otro transporte
select pg_temp.ej('a7', $$select public.fn_transporte_llegada(pg_temp.k(2), pg_temp.tid(1), current_date - 1)$$);

-- B. Devolver SAT Ruta Taller por agencia, parcial 2 de 3 (T2)
select pg_temp.ej('b1', format($$select public.fn_transporte_prever(pg_temp.k(3), %s, 'SALIDA', 'AGENCIA_NUESTRA', 'Agencia ficticia', null, 1, current_date, null)$$, pg_temp.tj(2)));
select pg_temp.ej('b2', format($$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(3), current_date,
  (select array_agg(id order by id) from (select id from public.trabajo_equipos where trabajo_id = %s order by id limit 2) x), 'SEG-9001-2')$$, pg_temp.tj(2)));
select pg_temp.ej('b3', format($$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(3), current_date,
  (select array_agg(id order by id) from (select id from public.trabajo_equipos where trabajo_id = %s order by id limit 2) x), 'SEG-9001-2')$$, pg_temp.tj(2)));
-- misma clave con otros datos: sin filas ni seguimiento, otra fecha, otro transporte
select pg_temp.ej('b4', $$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(3), current_date, null, null)$$);
select pg_temp.ej('b5', format($$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(3), current_date - 1,
  (select array_agg(id order by id) from (select id from public.trabajo_equipos where trabajo_id = %s order by id limit 2) x), 'SEG-9001-2')$$, pg_temp.tj(2)));
select pg_temp.ej('b6', $$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(1), current_date, null, 'SEG-9001-2')$$);
select pg_temp.ej('b7', $$select public.fn_transporte_enviar(pg_temp.k(5), pg_temp.tid(3), current_date, null, null)$$);
select pg_temp.ej('b8', $$select public.fn_transporte_llegada(pg_temp.k(6), pg_temp.tid(3), current_date)$$);
select pg_temp.ej('b9', $$select public.fn_transporte_llegada(pg_temp.k(6), pg_temp.tid(3), current_date)$$);

-- C. Viene a recogerlo su mensajería (T5): enviar deja el transporte en camino; la incidencia no cambia el estado
select pg_temp.ej('c1', format($$select public.fn_transporte_prever(pg_temp.k(9), %s, 'SALIDA', 'MENSAJERIA_CLIENTE', 'Su agencia ficticia', 'SEG-9001-4', 1, current_date, null)$$, pg_temp.tj(5)));
select pg_temp.ej('c2', $$select public.fn_transporte_enviar(pg_temp.k(10), pg_temp.tid(9), current_date, null, null)$$);
select pg_temp.ej('c3', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(9), 'INCIDENCIA', 'Bulto dañado (ficticio)')$$);
select pg_temp.ej('c4', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(9), 'INCIDENCIA', 'Bulto dañado (ficticio)')$$);
-- misma clave de la incidencia reutilizada para anular, con otra nota, sobre otro transporte
select pg_temp.ej('c5', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(9), 'ANULADO', 'Bulto dañado (ficticio)')$$);
select pg_temp.ej('c6', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(9), 'INCIDENCIA', 'Otra nota (ficticia)')$$);
select pg_temp.ej('c7', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(3), 'INCIDENCIA', 'Bulto dañado (ficticio)')$$);
select pg_temp.ej('c8', $$select public.fn_transporte_estado(pg_temp.k(22), pg_temp.tid(9), 'RESUELTA', 'Reenviado (ficticio)')$$);
select pg_temp.ej('c9', $$select public.fn_transporte_estado(pg_temp.k(22), pg_temp.tid(9), 'RESUELTA', 'Reenviado (ficticio)')$$);
select pg_temp.ej('c10', $$select public.fn_transporte_llegada(pg_temp.k(23), pg_temp.tid(9), current_date)$$);

-- D. Un equipo que trae nuestro técnico (RECOGIDO) no se absorbe por una llegada de agencia sin filas
reset role;
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion)
values (pg_temp.tj(1), 1, 'RECOGIDO'), (pg_temp.tj(1), 1, 'EN_CLIENTE');
select pg_temp.como('1'); set local role authenticated;
select pg_temp.ej('d1', format($$select public.fn_transporte_prever(pg_temp.k(20), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 1, null, null)$$, pg_temp.tj(1)));
select pg_temp.ej('d2', $$select public.fn_transporte_llegada(pg_temp.k(21), pg_temp.tid(20), current_date)$$);

-- E. Controles
select pg_temp.ej('e1', format($$select public.fn_transporte_prever(pg_temp.k(11), %s, 'ENTRADA', 'MENSAJERIA_CLIENTE', null, null, null, null, null)$$, pg_temp.tj(3)));
select pg_temp.ej('e2', format($$select public.fn_transporte_prever(pg_temp.k(13), %s, 'ENTRADA', 'OTRO', null, null, null, null, null)$$, pg_temp.tj(1)));
select pg_temp.ej('e3', $$select public.fn_transporte_llegada(pg_temp.k(14), pg_temp.tid(9), current_date + 2)$$);
select pg_temp.ej('e4', $$select public.fn_transporte_enviar(pg_temp.k(15), pg_temp.tid(1), current_date, null, null)$$);
select pg_temp.ej('e5', $$select public.fn_transporte_estado(pg_temp.k(16), pg_temp.tid(3), 'ANULADO', 'prueba')$$);

-- F. Un bloque de 2 unidades: el reintento devuelve las mismas unidades
reset role;
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en) values (pg_temp.tj(5), 2, 'TERMINADO', current_date);
select pg_temp.como('1'); set local role authenticated;
select pg_temp.ej('f1', format($$select public.fn_transporte_prever(pg_temp.k(24), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, null, null, null)$$, pg_temp.tj(5)));
select pg_temp.ej('f2', $$select public.fn_transporte_enviar(pg_temp.k(25), pg_temp.tid(24), current_date, null, null)$$);
select pg_temp.ej('f3', $$select public.fn_transporte_enviar(pg_temp.k(25), pg_temp.tid(24), current_date, null, null)$$);

-- I. Autorrevisión: no se resuelve la incidencia de un transporte ANULADO; la llegada de una SALIDA no admite filas
select pg_temp.ej('i1', format($$select public.fn_transporte_prever(pg_temp.k(41), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, null, null, null)$$, pg_temp.tj(2)));
select pg_temp.ej('i2', $$select public.fn_transporte_estado(pg_temp.k(42), pg_temp.tid(41), 'INCIDENCIA', 'Aviso previo (ficticio)')$$);
select pg_temp.ej('i3', $$select public.fn_transporte_estado(pg_temp.k(43), pg_temp.tid(41), 'ANULADO', 'Ya no sale (ficticio)')$$);
select pg_temp.ej('i4', $$select public.fn_transporte_estado(pg_temp.k(44), pg_temp.tid(41), 'RESUELTA', 'Intento de resolver (ficticio)')$$);
-- T6 es de otro técnico: su envío se prevé y sale desde oficina; la llegada con filas se rechaza y sin filas se acepta
select pg_temp.ej('i5', format($$select public.fn_transporte_prever(pg_temp.k(40), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, null, null, null)$$, pg_temp.tj(6)));
select pg_temp.ej('i6', $$select public.fn_transporte_enviar(pg_temp.k(48), pg_temp.tid(40), current_date, null, null)$$);
select pg_temp.ej('i7', format($$select public.fn_transporte_llegada(pg_temp.k(49), pg_temp.tid(40), current_date,
  (select array_agg(id order by id) from public.trabajo_equipos where trabajo_id = %s))$$, pg_temp.tj(6)));
select pg_temp.ej('i8', $$select public.fn_transporte_llegada(pg_temp.k(50), pg_temp.tid(40), current_date)$$);

-- G. El cliente viene en persona (T4): se lo lleva y queda recibido en el acto
select pg_temp.ej('g1', format($$select public.fn_transporte_prever(pg_temp.k(7), %s, 'SALIDA', 'CLIENTE_EN_PERSONA', null, null, null, null, null)$$, pg_temp.tj(4)));
select pg_temp.ej('g2', $$select public.fn_transporte_enviar(pg_temp.k(8), pg_temp.tid(7), current_date, null, null)$$);

-- ===== Administración también gestiona =====
reset role; select pg_temp.como('0'); set local role authenticated;
select pg_temp.ej('h1', format($$select public.fn_transporte_prever(pg_temp.k(30), %s, 'SALIDA', 'TECNICO', null, null, null, null, null)$$, pg_temp.tj(2)));

-- ===== Técnico: no ejecuta nada (el rol se comprueba antes que la clave) y no escribe directo =====
reset role; select pg_temp.como('2'); set local role authenticated;
select pg_temp.ej('t1', format($$select public.fn_transporte_prever(pg_temp.k(18), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, null, null, null)$$, pg_temp.tj(2)));
select pg_temp.ej('t2', format($$select public.fn_transporte_prever(pg_temp.k(1), %s, 'ENTRADA', 'AGENCIA_NUESTRA', 'Agencia ficticia', 'SEG-9001-1', 2, current_date, null)$$, pg_temp.tj(1)));
select pg_temp.ej('t3', $$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(3), current_date, null, null)$$);
select pg_temp.ej('t4', $$select public.fn_transporte_llegada(pg_temp.k(2), pg_temp.tid(1), current_date)$$);
select pg_temp.ej('t5', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(9), 'INCIDENCIA', 'Bulto dañado (ficticio)')$$);
select pg_temp.ej('t6', $$update public.transportes set estado = 'ANULADO' returning id::text$$);
select pg_temp.ej('t7', $$insert into public.transportes (clave_operacion, trabajo_id, sentido, medio) select pg_temp.k(99), id, 'SALIDA', 'TECNICO' from public.trabajos limit 1 returning id::text$$);
insert into r values ('t8', 'ok:' || (select count(*)::text from public.transportes));
insert into r values ('t11', 'ok:' || (select count(*)::text from public.transportes where trabajo_id = pg_temp.tj(6)));
insert into r values ('t12', 'ok:' || (select count(*)::text from public.trabajos where id = pg_temp.tj(6)));
select pg_temp.ej('t9', $$select public.fn_transporte_rol()::text$$);
select pg_temp.ej('t10', $$select public.fn_transporte_misma_peticion(pg_temp.k(1), '{}'::jsonb)::text$$);

-- el otro técnico (a3), dueño del trabajo T6, sí ve su transporte (control positivo de la RLS)
reset role; select pg_temp.como('3'); set local role authenticated;
insert into r values ('t13', 'ok:' || (select count(*)::text from public.transportes where trabajo_id = pg_temp.tj(6)));
insert into r values ('t14', 'ok:' || (select count(*)::text from public.trabajos where id = pg_temp.tj(6)));

-- ===== Sin sesión (anon) =====
reset role; select set_config('request.jwt.claims', '', true); set local role anon;
select pg_temp.ej('x1', format($$select public.fn_transporte_prever(pg_temp.k(19), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, null, null, null)$$, pg_temp.tj(2)));
select pg_temp.ej('x2', $$select public.fn_transporte_enviar(pg_temp.k(4), pg_temp.tid(3), current_date, null, null)$$);
select pg_temp.ej('x3', $$select public.fn_transporte_llegada(pg_temp.k(2), pg_temp.tid(1), current_date)$$);
select pg_temp.ej('x4', $$select public.fn_transporte_estado(pg_temp.k(17), pg_temp.tid(9), 'INCIDENCIA', 'Bulto dañado (ficticio)')$$);
select pg_temp.ej('x5', $$select count(*)::text from public.transportes$$);
reset role;

-- ===== J. Decisiones del 15/12: D-T2 = B, portes (D-T5), piezas sin equipo y «Lo trae el técnico» =====
-- T7 reparación en taller abierta para el equipo de T3 (que se hace en el centro) · T8 reparación en taller sin ninguna fila de equipos
-- T9 mantenimiento en taller con 1 equipo en el cliente que traerá nuestro técnico
reset role;
insert into public.trabajos (plan_id, tipo, donde_se_hace, tecnico_id) values
  ('9001-03-01', 'REPARACION', 'TALLER', null), ('9001-02-01', 'REPARACION', 'TALLER', null), ('9001-04-01', 'MANTENIMIENTO', 'TALLER', null);
insert into tj select 6 + row_number() over (order by id), id from public.trabajos where id > (select max(id) from tj);
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion) values (pg_temp.tj(7), 1, 'EN_CLIENTE'), (pg_temp.tj(9), 1, 'EN_CLIENTE');
select pg_temp.como('1'); set local role authenticated;
-- D-T2 = B
select pg_temp.ej('j1', format($$select public.fn_transporte_prever(pg_temp.k(70), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 1, null, null)$$, pg_temp.tj(3)));
select pg_temp.ej('j2', format($$select public.fn_transporte_prever(pg_temp.k(51), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 1, null, null)$$, pg_temp.tj(7)));
select pg_temp.ej('j3', $$select public.fn_transporte_llegada(pg_temp.k(52), pg_temp.tid(51), current_date)$$);
-- Portes
select pg_temp.ej('j4', format($$select public.fn_transporte_prever(pg_temp.k(53), %s, 'ENTRADA', 'TECNICO', null, null, 1, null, null)$$, pg_temp.tj(9)));
select pg_temp.ej('j5', format($$select public.fn_transporte_prever(pg_temp.k(54), %s, 'ENTRADA', 'OTRO', null, null, 1, null, 'Sobre sin remitente', 'JUSTO', 'EQUIPOS')$$, pg_temp.tj(9)));
select pg_temp.ej('j6', format($$select public.fn_transporte_prever(pg_temp.k(55), %s, 'ENTRADA', 'MENSAJERIA_CLIENTE', null, null, 1, null, 'Tornillería ficticia', 'PAGADOS', 'PIEZAS')$$, pg_temp.tj(8)));
select pg_temp.ej('j7', format($$select public.fn_transporte_prever(pg_temp.k(55), %s, 'ENTRADA', 'MENSAJERIA_CLIENTE', null, null, 1, null, 'Tornillería ficticia', 'DEBIDOS', 'PIEZAS')$$, pg_temp.tj(8)));
-- Piezas sin equipo
select pg_temp.ej('j8', format($$select public.fn_transporte_prever(pg_temp.k(56), %s, 'ENTRADA', 'MENSAJERIA_CLIENTE', null, null, 1, null, null, null, 'PIEZAS')$$, pg_temp.tj(8)));
select pg_temp.ej('j9', $$select public.fn_transporte_llegada(pg_temp.k(57), pg_temp.tid(55), current_date)$$);
select pg_temp.ej('j10', format($$select public.fn_transporte_prever(pg_temp.k(58), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, 1, null, 'Placa ficticia de repuesto', null, 'PIEZAS')$$, pg_temp.tj(3)));
select pg_temp.ej('j11', $$select public.fn_transporte_enviar(pg_temp.k(59), pg_temp.tid(58), current_date, array[1]::bigint[], null)$$);
select pg_temp.ej('j12', $$select public.fn_transporte_enviar(pg_temp.k(60), pg_temp.tid(58), current_date, null, null)$$);
select pg_temp.ej('j13', $$select public.fn_transporte_llegada(pg_temp.k(61), pg_temp.tid(58), current_date, array[1]::bigint[])$$);
select pg_temp.ej('j14', $$select public.fn_transporte_llegada(pg_temp.k(62), pg_temp.tid(58), current_date)$$);
select pg_temp.ej('j17', $$select public.fn_transporte_llegada(pg_temp.k(65), pg_temp.tid(58), current_date)$$);
select pg_temp.ej('j15', format($$select public.fn_transporte_prever(pg_temp.k(63), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, 1, null, null, null, 'CAJA')$$, pg_temp.tj(3)));
-- «Lo trae el técnico»
select pg_temp.ej('j16', $$select public.fn_transporte_llegada(pg_temp.k(64), pg_temp.tid(53), current_date)$$);
reset role;

-- K. Mensajes en español en vez de errores en bruto de PostgreSQL (R-035 P2)
select pg_temp.como('1'); set local role authenticated;
select pg_temp.ej('k1', format($$select public.fn_transporte_prever(pg_temp.k(80), %s, 'LATERAL', 'AGENCIA_NUESTRA')$$, pg_temp.tj(7)));
select pg_temp.ej('k2', format($$select public.fn_transporte_prever(pg_temp.k(81), %s, 'ENTRADA', 'DRON')$$, pg_temp.tj(7)));
select pg_temp.ej('k3', format($$select public.fn_transporte_prever(pg_temp.k(82), %s, 'ENTRADA', 'OTRO', null, null, null, null, '  ')$$, pg_temp.tj(7)));
select pg_temp.ej('k4', format($$select public.fn_transporte_prever(pg_temp.k(83), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 0)$$, pg_temp.tj(7)));
select pg_temp.ej('k5', $$select public.fn_transporte_enviar(pg_temp.k(85), pg_temp.tid(58), null)$$);
select pg_temp.ej('k6a', format($$select public.fn_transporte_prever(pg_temp.k(86), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, 1, null, 'Pieza ficticia', null, 'PIEZAS')$$, pg_temp.tj(3)));
select pg_temp.ej('k6b', $$select public.fn_transporte_enviar(pg_temp.k(87), pg_temp.tid(86), current_date)$$);
select pg_temp.ej('k6c', $$select public.fn_transporte_llegada(pg_temp.k(88), pg_temp.tid(86), current_date - 1)$$);
reset role;

-- L. R-036 (15/12): P1 salida con fecha futura, para todo contenido · P2 filas ajenas o inexistentes en la llegada de una entrada
-- T10 mantenimiento en taller (plan 05) con 3 equipos EN_CLIENTE y 1 TERMINADO
reset role;
insert into public.trabajos (plan_id, tipo, donde_se_hace, tecnico_id) values ('9001-05-01', 'MANTENIMIENTO', 'TALLER', null);
insert into tj select 10, id from public.trabajos where id > (select max(id) from tj);
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en) values
  (pg_temp.tj(10), 1, 'EN_CLIENTE', null), (pg_temp.tj(10), 1, 'EN_CLIENTE', null), (pg_temp.tj(10), 1, 'EN_CLIENTE', null),
  (pg_temp.tj(10), 1, 'TERMINADO', current_date);
create function pg_temp.fl(t int, n int) returns bigint language sql security definer set search_path = '' as $$
  select id from (select id, row_number() over (order by id) rn from public.trabajo_equipos where trabajo_id = pg_temp.tj(t)) q where rn = n $$;
select pg_temp.como('1'); set local role authenticated;
-- P1: piezas por agencia, piezas en persona y equipos en persona con salida a hoy + 400 días
select pg_temp.ej('l1', format($$select public.fn_transporte_prever(pg_temp.k(95), %s, 'SALIDA', 'AGENCIA_NUESTRA', null, null, 1, null, 'Pieza ficticia', null, 'PIEZAS')$$, pg_temp.tj(10)));
select pg_temp.ej('l2', $$select public.fn_transporte_enviar(pg_temp.k(96), pg_temp.tid(95), current_date + 400)$$);
select pg_temp.ej('l3', format($$select public.fn_transporte_prever(pg_temp.k(97), %s, 'SALIDA', 'CLIENTE_EN_PERSONA', null, null, 1, null, 'Pieza ficticia', null, 'PIEZAS')$$, pg_temp.tj(10)));
select pg_temp.ej('l4', $$select public.fn_transporte_enviar(pg_temp.k(98), pg_temp.tid(97), current_date + 400)$$);
select pg_temp.ej('l5', format($$select public.fn_transporte_prever(pg_temp.k(99), %s, 'SALIDA', 'CLIENTE_EN_PERSONA', null, null, 1, null, null, null, 'EQUIPOS')$$, pg_temp.tj(10)));
-- «Mañana» en la hora de Madrid, que es la que usa la función: con current_date (UTC en Actions) falla cada noche de 00:00 a 01:00 (02:00 en verano), cuando en Madrid ya es el día siguiente.
select pg_temp.ej('l6', $$select public.fn_transporte_enviar(pg_temp.k(100), pg_temp.tid(99), (now() at time zone 'Europe/Madrid')::date + 1)$$);
-- control positivo: la misma salida con la fecha de hoy se acepta (y queda EN_CAMINO, no bloqueada)
select pg_temp.ej('l7', $$select public.fn_transporte_enviar(pg_temp.k(101), pg_temp.tid(95), current_date)$$);
select pg_temp.ej('l8', $$select public.fn_transporte_llegada(pg_temp.k(102), pg_temp.tid(95), current_date)$$);
-- P2: entrada de 3 equipos; filas con una ajena (de T9) y una inexistente
select pg_temp.ej('l9', format($$select public.fn_transporte_prever(pg_temp.k(103), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 3, null, null)$$, pg_temp.tj(10)));
select pg_temp.ej('l10', format($$select public.fn_transporte_llegada(pg_temp.k(104), pg_temp.tid(103), current_date, array[%s, %s, %s, 7000001]::bigint[])$$,
  pg_temp.fl(10, 1), pg_temp.fl(10, 2), pg_temp.fl(9, 1)));
select pg_temp.ej('l11', format($$select public.fn_transporte_llegada(pg_temp.k(105), pg_temp.tid(103), current_date, array[%s, 7000001]::bigint[])$$, pg_temp.fl(10, 1)));
select pg_temp.ej('l12', format($$select public.fn_transporte_llegada(pg_temp.k(106), pg_temp.tid(103), current_date, array[%s, %s]::bigint[])$$, pg_temp.fl(10, 1), pg_temp.fl(9, 1)));
-- control positivo: con dos filas propias entran esas dos y la tercera sigue en el cliente
select pg_temp.ej('l13', format($$select public.fn_transporte_llegada(pg_temp.k(107), pg_temp.tid(103), current_date, array[%s, %s]::bigint[])$$, pg_temp.fl(10, 1), pg_temp.fl(10, 2)));
reset role;

-- ===== Resultados =====
-- A
select alike((select v from r where caso = 'a1'), 'ok:%', 'A1. prever la entrada por agencia nuestra devuelve el id');
select is((select v from r where caso = 'a2'), (select v from r where caso = 'a1'), 'A2. reintento de prever con la misma clave: el mismo id');
select is((select count(*)::int from public.transportes where clave_operacion = pg_temp.k(1)), 1, 'A3. el reintento de prever no crea un segundo transporte');
select is((select v from r where caso = 'a3'), 'ok:2', 'A4. la llegada recibe las 2 unidades');
select is((select v from r where caso = 'a4'), 'ok:2', 'A5. reintento de la llegada: mismas unidades');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recibir' and datos::text like '%RECOGIDA_AGENCIA%'
           and registro_id in (select id::text from (select id from public.trabajo_equipos where trabajo_id = pg_temp.tj(1) order by id limit 2) x)), 2,
  'A6. el reintento de la llegada no duplica la recepción (2 eventos, origen RECOGIDA_AGENCIA)');
select alike((select v from r where caso = 'a5'), 'error:%otros datos%', 'A7. prever con la misma clave y otros datos se rechaza');
select alike((select v from r where caso = 'a6'), 'error:%otra operación%', 'A8. una clave de prever usada en llegada se rechaza («otra operación»)');
select alike((select v from r where caso = 'a7'), 'error:%otros datos%', 'A9. llegada con la misma clave y otra fecha se rechaza (P2-11)');
-- B
select is((select v from r where caso = 'b2'), 'ok:2', 'B1. enviar 2 de 3');
select is((select v from r where caso = 'b3'), 'ok:2', 'B2. reintento de enviar con los mismos datos: mismas unidades');
select alike((select v from r where caso = 'b4'), 'error:%otros datos%', 'B3. enviar con la misma clave sin filas ni seguimiento se rechaza (P2-11)');
select alike((select v from r where caso = 'b5'), 'error:%otros datos%', 'B4. enviar con la misma clave y otra fecha se rechaza (P2-11)');
select alike((select v from r where caso = 'b6'), 'error:%otros datos%', 'B5. enviar con la misma clave sobre OTRO transporte se rechaza y no lo marca como enviado (P2-11)');
select is(pg_temp.tr(pg_temp.tid(1)), 'RECIBIDO|-|' || current_date || '|2', 'B6. ese otro transporte no se ha tocado por la clave reutilizada');
select is(pg_temp.sit(2), 'ENTREGADOx1,ENTREGADOx1,TERMINADOx1', 'B7. 2 entregados y 1 sigue terminado');
select alike((select v from r where caso = 'b7'), 'error:%ya no está previsto%', 'B8. el mismo transporte no se envía dos veces con otra clave');
select is((select v from r where caso = 'b8'), 'ok:2', 'B9. el cliente confirma la recepción');
select is((select v from r where caso = 'b9'), 'ok:2', 'B10. reintento de la confirmación: mismas unidades');
select is(pg_temp.tr(pg_temp.tid(3)), 'RECIBIDO|' || current_date || '|' || current_date || '|2', 'B11. transporte recibido con sus fechas');
-- C
select is((select v from r where caso = 'c2'), 'ok:1', 'C1. recoge su mensajería: sale 1 unidad');
select alike(pg_temp.tr(pg_temp.tid(9)), 'RECIBIDO|%', 'C2. al final de C el transporte está recibido (tras resolver la incidencia y confirmar)');
select is((select v from r where caso = 'c3'), 'ok:INCIDENCIA', 'C3. la incidencia se registra');
select is((select v from r where caso = 'c4'), 'ok:INCIDENCIA', 'C4. reintento de la incidencia: el mismo resultado (P1-1)');
select alike((select v from r where caso = 'c5'), 'error:%otros datos%', 'C5. la clave de una incidencia reutilizada para ANULAR se rechaza y no anula (P2-11)');
select alike((select v from r where caso = 'c6'), 'error:%otros datos%', 'C6. la misma clave con otra nota se rechaza (P2-11)');
select alike((select v from r where caso = 'c7'), 'error:%otros datos%', 'C7. la misma clave sobre otro transporte se rechaza (P2-11)');
select is((select v from r where caso = 'c8'), 'ok:RESUELTA', 'C8. resolver la incidencia');
select is((select v from r where caso = 'c9'), 'ok:RESUELTA', 'C9. reintento de resolver: el mismo resultado');
select is((select v from r where caso = 'c10'), 'ok:1', 'C10. tras resolver, el cliente confirma');
select is((select estado from public.transportes where id = pg_temp.tid(9)), 'RECIBIDO', 'C11. la incidencia no impidió la llegada ni cambió el estado por sí sola');
select is((select count(*)::int from public.eventos where tipo = 'transporte_estado'
           and (datos ->> 'transporte_id')::bigint = pg_temp.tid(9) and (datos ->> 'trabajo_id')::bigint = pg_temp.tj(5)), 2,
  'C12. los eventos de transporte_estado llevan trabajo_id (P2-12)');
-- D
select is((select v from r where caso = 'd2'), 'ok:1', 'D1. llegada sin filas: entra solo el EN_CLIENTE');
select is(pg_temp.sit(1), 'EN_TALLERx1,EN_TALLERx1,RECOGIDOx1,EN_TALLERx1', 'D2. el RECOGIDO de nuestro técnico sigue de camino (no se absorbe)');
-- E
select alike((select v from r where caso = 'e1'), 'error:%se hace en el centro%', 'E1. prever una entrada en un trabajo del centro se rechaza');
select alike((select v from r where caso = 'e2'), 'error:Con el medio «Otro» hay que escribir una nota', 'E2. medio OTRO sin nota se rechaza, en español');
select alike((select v from r where caso = 'e3'), 'error:%Fecha%', 'E3. llegada con fecha futura se rechaza');
select alike((select v from r where caso = 'e4'), 'error:%es de entrada%', 'E4. enviar un transporte de entrada se rechaza');
select alike((select v from r where caso = 'e5'), 'error:%Solo se anula%', 'E5. anular uno que ya salió se rechaza');
-- F
select is((select v from r where caso = 'f2'), 'ok:2', 'F1. enviar un bloque de 2 unidades');
select is((select v from r where caso = 'f3'), 'ok:2', 'F2. reintento: las mismas 2 unidades');
select is((select registro_id from public.eventos where clave_operacion = pg_temp.k(25)), '2', 'F3. registro_id del evento enviar = unidades, estable (P2-13)');
-- G, H
select alike(pg_temp.tr(pg_temp.tid(7)), 'RECIBIDO|%', 'G1. el cliente que viene en persona: recibido en el acto');
select alike((select v from r where caso = 'h1'), 'ok:%', 'H1. administración también gestiona transportes');
-- Técnico
select is((select count(*)::int from r where caso in ('t1', 't2', 't3', 't4', 't5') and v like 'error:Solo oficina y administración%'), 5,
  'T1. el técnico no ejecuta ninguna de las 4 operaciones (ni con una clave ya usada): primero el rol');
select alike((select v from r where caso = 't6'), 'error:%', 'T2. el técnico no actualiza la tabla directamente');
select alike((select v from r where caso = 't7'), 'error:%', 'T3. el técnico no inserta en la tabla directamente');
select cmp_ok((select substring(v from 4)::int from r where caso = 't8'), '>', 0, 'T4. el técnico lee los transportes de los trabajos que ve (RLS heredada)');
select is((select count(*)::int from r where caso in ('t9', 't10') and v like 'error:permission denied%'), 2,
  'T5. el técnico no ejecuta las funciones auxiliares');
-- anon
select is((select count(*)::int from r where caso in ('x1', 'x2', 'x3', 'x4') and v like 'error:%permission denied%'), 4, 'X1. anon no ejecuta ninguna operación');
select alike((select v from r where caso = 'x5'), 'error:%permission denied%', 'X2. anon no lee la tabla');
select ok(not has_function_privilege('anon', 'public.fn_transporte_prever(uuid,bigint,text,text,text,text,integer,date,text,text,text)', 'execute')
      and not has_function_privilege('anon', 'public.fn_transporte_enviar(uuid,bigint,date,bigint[],text)', 'execute')
      and not has_function_privilege('anon', 'public.fn_transporte_llegada(uuid,bigint,date,bigint[])', 'execute')
      and not has_function_privilege('anon', 'public.fn_transporte_estado(uuid,bigint,text,text)', 'execute'), 'X3. anon sin EXECUTE en las 4 operaciones');
select ok(has_function_privilege('authenticated', 'public.fn_transporte_prever(uuid,bigint,text,text,text,text,integer,date,text,text,text)', 'execute')
      and has_function_privilege('authenticated', 'public.fn_transporte_enviar(uuid,bigint,date,bigint[],text)', 'execute')
      and has_function_privilege('authenticated', 'public.fn_transporte_llegada(uuid,bigint,date,bigint[])', 'execute')
      and has_function_privilege('authenticated', 'public.fn_transporte_estado(uuid,bigint,text,text)', 'execute'), 'X4. authenticated con EXECUTE en las 4 operaciones');
select ok(not has_function_privilege('authenticated', 'public.fn_transporte_rol()', 'execute')
      and not has_function_privilege('authenticated', 'public.fn_transporte_misma_peticion(uuid,jsonb)', 'execute'),
  'X5. las ayudas internas no son ejecutables desde fuera');
-- RLS heredada, en negativo (R-022 P2-1): un técnico no ve el transporte de un trabajo que no ve
select is((select v from r where caso = 't12'), 'ok:0', 'R1. el técnico a2 no ve el trabajo T6 (de otro técnico)');
select is((select v from r where caso = 't11'), 'ok:0', 'R2. el técnico a2 no ve el transporte de ese trabajo (la RLS de transportes hereda la de trabajos)');
select is((select v from r where caso = 't14'), 'ok:1', 'R3. el otro técnico sí ve su trabajo (control positivo)');
select is((select v from r where caso = 't13'), 'ok:1', 'R4. y sí ve su transporte (control positivo)');
-- Autorrevisión: incidencia de un transporte anulado y llegada de una salida con filas
select is((select v from r where caso = 'i2'), 'ok:INCIDENCIA', 'N1. incidencia en un transporte previsto');
select is((select v from r where caso = 'i3'), 'ok:ANULADO', 'N2. se anula antes de salir');
select alike((select v from r where caso = 'i4'), 'error:%está anulado%', 'N3. no se resuelve la incidencia de un transporte ANULADO');
select is((select estado || '|' || (incidencia is not null)::text from public.transportes where id = pg_temp.tid(41)), 'ANULADO|true',
  'N4. el transporte anulado queda como estaba (la incidencia sigue abierta)');
select is((select v from r where caso = 'i6'), 'ok:1', 'N5. el envío de T6 sale');
select alike((select v from r where caso = 'i7'), 'error:%no admite filas%', 'N6. la llegada de una salida rechaza p_filas en vez de ignorarlo');
select is((select estado from public.transportes where id = pg_temp.tid(40)), 'RECIBIDO', 'N7. tras la llegada sin filas el envío queda recibido');
select is((select v from r where caso = 'i8'), 'ok:1', 'N8. la llegada de la salida sin filas confirma lo que salió');
-- J
select alike((select v from r where caso = 'j1'), 'error:%abrir un trabajo de reparación en taller%', 'J1. D-T2 = B: la entrada de equipos de un trabajo del centro se rechaza y dice qué hacer (ya no «pendiente de decisión»)');
select is((select v from r where caso = 'j2') || '|' || (select v from r where caso = 'j3') || '|' || pg_temp.sit(7), 'ok:' || pg_temp.tid(51) || '|ok:1|EN_TALLERx1',
  'J2. D-T2 = B: con un trabajo de reparación en taller, el equipo del centro se prevé y se recibe por ese trabajo');
select is((select portes from public.transportes where id = pg_temp.tid(55)), 'PAGADOS', 'J3. D-T5: los portes PAGADOS se guardan');
select ok((select portes is null from public.transportes where id = pg_temp.tid(53)), 'J4. D-T5: los portes pueden quedar vacíos');
select alike((select v from r where caso = 'j5'), 'error:%PAGADOS o DEBIDOS%', 'J5. D-T5: un valor de portes que no es PAGADOS ni DEBIDOS se rechaza');
select alike((select v from r where caso = 'j7'), 'error:%otros datos%', 'J6. D-T5: la misma clave con otros portes se rechaza (los portes entran en la comparación del reintento)');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'transportes'
           and (column_name like '%importe%' or column_name like '%precio%' or column_name like '%coste%')), 0, 'J7. D-T5: sin importes en la tabla');
select alike((select v from r where caso = 'j8'), 'error:%qué piezas son%', 'J8. piezas sin equipo: sin notas se rechaza');
select is((select v from r where caso = 'j9') || '|' || pg_temp.tr(pg_temp.tid(55)), 'ok:0|RECIBIDO|-|' || current_date || '|0',
  'J9. piezas sin equipo en un trabajo sin filas: la llegada confirma 0 unidades y no pide equipos pendientes');
select alike((select v from r where caso = 'j11'), 'error:%no lleva filas%', 'J10. un envío de piezas con filas se rechaza');
select is((select v from r where caso = 'j12') || '|' || pg_temp.tr(pg_temp.tid(58)) || '|' || pg_temp.sit(3), 'ok:0|RECIBIDO|' || current_date || '|' || current_date || '|0|EN_CLIENTEx1',
  'J11. un envío de piezas en un trabajo del centro sale sin tocar sus equipos (la llegada posterior lo cierra)');
select alike((select v from r where caso = 'j13'), 'error:%no lleva filas%', 'J12. la llegada de piezas con filas se rechaza');
select alike((select v from r where caso = 'j17'), 'error:%no está pendiente de llegar%', 'J13. la llegada de piezas ya recibidas no se repite con otra clave');
select alike((select v from r where caso = 'j15'), 'error:%Contenido no válido%', 'J14. un contenido que no es EQUIPOS ni PIEZAS se rechaza');
select is((select count(*)::int from public.eventos where tipo = 'transporte_llegada' and (datos ->> 'transporte_id')::bigint = pg_temp.tid(55)), 1,
  'J15. la llegada de piezas queda en eventos con su transporte_id');
select is((select v from r where caso = 'j16') || '|' || pg_temp.sit(9), 'ok:1|EN_TALLERx1', 'J16. «Lo trae el técnico»: la llegada con medio TECNICO recibe el equipo (el origen que queda en la recepción se prueba en 079, con la 180000)');
-- K
select alike((select v from r where caso = 'k1'), 'error:Sentido no válido: LATERAL%', 'K1. un sentido desconocido se dice en español');
select alike((select v from r where caso = 'k2'), 'error:Medio de transporte no válido: DRON', 'K2. un medio desconocido se dice en español');
select alike((select v from r where caso = 'k3'), 'error:Con el medio «Otro» hay que escribir una nota', 'K3. medio OTRO con la nota en blanco');
select alike((select v from r where caso = 'k4'), 'error:Los bultos tienen que ser 1 o más', 'K4. bultos 0');
select alike((select v from r where caso = 'k5'), 'error:Falta la fecha de salida', 'K5. enviar sin fecha');
select alike((select v from r where caso = 'k6c'), 'error:La llegada (%) no puede ser anterior a la salida (%)', 'K6. llegada anterior a la salida');
select is((select count(*)::int from r where caso like 'k%' and (v like '%violates%' or v like '%null value%' or v like '%check constraint%')), 0,
  'K7. ningún error de estos casos es un mensaje en bruto de PostgreSQL');
-- L (R-036)
select alike((select v from r where caso = 'l2'), 'error:La fecha de salida (%) no puede ser posterior a hoy (%)', 'L1. P1: un envío de piezas por agencia con salida a hoy + 400 días se rechaza');
select is((select estado || '|' || coalesce(fecha_salida::text, '-') from public.transportes where id = pg_temp.tid(95)) , 'RECIBIDO|' || current_date, 'L2. …control positivo: el mismo envío con la salida de hoy se acepta y, con la llegada de hoy, queda RECIBIDO (no queda bloqueado)');
select is((select v from r where caso = 'l7') || '|' || (select v from r where caso = 'l8'), 'ok:0|ok:0', 'L3. …cada paso (salida de hoy y llegada de hoy) se confirma con 0 unidades');
select alike((select v from r where caso = 'l4'), 'error:La fecha de salida (%) no puede ser posterior a hoy (%)', 'L4. P1: un envío de piezas EN PERSONA con salida futura se rechaza');
select is((select estado || '|' || coalesce(fecha_salida::text, '-') || '|' || coalesce(fecha_llegada::text, '-') from public.transportes where id = pg_temp.tid(97)), 'PREVISTO|-|-',
  'L5. …y no queda RECIBIDO en el futuro: el transporte sigue PREVISTO sin fechas');
select alike((select v from r where caso = 'l6'), 'error:La fecha de salida (%) no puede ser posterior a hoy (%)', 'L6. P1: el contenido EQUIPOS en persona con salida de mañana también se rechaza');
select is((select estado || '|' || coalesce(fecha_salida::text, '-') from public.transportes where id = pg_temp.tid(99)) || '|' || (select situacion from public.trabajo_equipos where id = pg_temp.fl(10, 4)), 'PREVISTO|-|TERMINADO',
  'L7. …sin tocar el equipo entregable: sigue TERMINADO');
select alike((select v from r where caso = 'l10'), 'error:Hay filas que no son de este trabajo o no existen: %7000001%', 'L8. P2: filas ajena e inexistente → error que nombra la inexistente');
select ok((select v from r where caso = 'l10') like '%' || pg_temp.fl(9, 1)::text || '%', 'L9. …y también nombra la fila ajena');
select alike((select v from r where caso = 'l11'), 'error:Hay filas que no son de este trabajo o no existen: 7000001', 'L10. P2: una fila válida y una inexistente → se rechaza la inexistente, nombrada');
select alike((select v from r where caso = 'l12'), 'error:Hay filas que no son de este trabajo o no existen: ' || pg_temp.fl(9, 1)::text, 'L11. P2: una fila válida y una de otro trabajo → se rechaza la ajena, nombrada');
select is((select v from r where caso = 'l13') || '|' || pg_temp.sit(10), 'ok:2|EN_TALLERx1,EN_TALLERx1,EN_CLIENTEx1,TERMINADOx1',
  'L12. control positivo: con dos filas propias entran esas dos y la tercera sigue en el cliente; los rechazos anteriores no dejaron nada a medias');
-- Esquema y trazabilidad
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname like 'fn\_transporte\_%'
           and not (prosecdef or proname in ('fn_transporte_rol', 'fn_transporte_misma_peticion', 'fn_transporte_origen_entrada'))), 0,
  'S1. las 4 operaciones son SECURITY DEFINER');
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname like 'fn\_transporte\_%'
           and not (coalesce(proconfig, '{}') @> array['search_path=""'])), 0, 'S2. todas con search_path vacío');
select is((select count(*)::int from public.eventos where tipo like 'transporte\_%'
           and not (datos ? 'transporte_id' and datos ? 'trabajo_id')), 0,
  'S3. cada evento de transporte lleva transporte_id y trabajo_id (P2-12)');
select is((select count(*)::int from public.eventos where tipo in ('transporte_enviar', 'transporte_llegada', 'transporte_estado')
           and not (datos ? 'args')), 0, 'S4. enviar, llegada y estado guardan los argumentos para comparar el reintento (P2-11)');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'transportes' and cmd <> 'SELECT'), 0,
  'S5. la tabla solo tiene política de lectura (se escribe por las funciones)');
select is((select count(*)::int from public.servicios), 0, 'S6. el transporte no crea servicios ni cambia vencimientos');

select * from finish();
rollback;
