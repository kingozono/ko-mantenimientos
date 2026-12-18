-- F-19 · La procedencia se hereda por la cadena origen_fila (18/12/2026). Solo datos ficticios (cliente 9001).
--
-- Al identificar un equipo, un disparador parte el bloque: nace una línea nueva que apunta a la que
-- la originó. La recogida se queda en la línea DE ORIGEN. Antes de este cambio, la línea nueva no la
-- acreditaba ninguna salida y al cerrarla no entraba ningún equipo al taller.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Si la cadena entrara en bucle, la prueba colgaría. Con tope, falla en seguida y se ve.
set local statement_timeout = '15s';

-- ===================== Datos ficticios =====================
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000089a1'), ('00000000-0000-0000-0000-0000000089a2');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000089a1', 'Tecnico ficticio uno', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000089a2', 'Tecnico ficticio dos', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '89', 'Centro ficticio 89' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-89-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '89';

-- Dos salidas del mismo día, cada una con su técnico: sirven para comprobar que la herencia no
-- cruza de una salida a otra.
insert into public.salidas (fecha, estado, tecnico_id) values
  (date '2026-12-18', 'CONFIRMADA', '00000000-0000-0000-0000-0000000089a1'),
  (date '2026-12-18', 'CONFIRMADA', '00000000-0000-0000-0000-0000000089a2');

insert into public.trabajos (plan_id, tipo, estado, donde_se_hace, centro_id)
select '9001-89-01', 'MANTENIMIENTO', 'ABIERTO', 'TALLER', id from public.centros where numero = '89';

-- Nueve líneas del mismo trabajo. Se encadenan a mano para probar la función sola, sin depender de
-- todo el camino de identificar.
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion)
select t.id, 1, 'RECOGIDO' from public.trabajos t, generate_series(1, 9);

create temp table f (n int primary key, id bigint);
grant all on f to public;
insert into f (n, id) select row_number() over (order by id), id from public.trabajo_equipos;

-- Los parámetros llevan prefijo: con el mismo nombre que la columna, «where f.n = n» se lee como
-- «f.n = f.n» y devuelve siempre la primera fila.
create function pg_temp.fila(p_n int) returns bigint language sql as $$ select id from f where f.n = p_n $$;
create function pg_temp.salida(p_n int) returns bigint language sql as $$
  select id from public.salidas order by id limit 1 offset (p_n - 1) $$;
-- ¿Acredita esta salida esta línea?
create function pg_temp.acredita(p_salida int, p_fila int) returns boolean language sql as $$
  select public.fn_recogida_fila_de_salida(pg_temp.salida(p_salida), pg_temp.fila(p_fila)) $$;

-- Cadenas: 2 nace de 1; 3 nace de 2 (dos saltos); 5 nace de 4 (cuyo origen no está acreditado).
update public.trabajo_equipos set origen_fila = pg_temp.fila(1) where id = pg_temp.fila(2);
update public.trabajo_equipos set origen_fila = pg_temp.fila(2) where id = pg_temp.fila(3);
update public.trabajo_equipos set origen_fila = pg_temp.fila(4) where id = pg_temp.fila(5);
-- Bucle a propósito: 6 apunta a 7 y 7 a 6. Un dato así no puede colgar el cierre de una salida.
update public.trabajo_equipos set origen_fila = pg_temp.fila(7) where id = pg_temp.fila(6);
update public.trabajo_equipos set origen_fila = pg_temp.fila(6) where id = pg_temp.fila(7);

-- Recogidas registradas. La 1 es la buena: mismo día que la salida y firmada por su técnico.
-- La 8 lleva otra fecha y la 9 otro autor: ninguna de las dos acredita.
insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
select ('00000000-0000-0000-0000-00000089000' || v.k)::uuid, 'trabajo_recoger', 'trabajos', t.id::text,
       jsonb_build_object('fecha', v.fecha, 'equipos', jsonb_build_array(jsonb_build_object('fila', pg_temp.fila(v.fila)))),
       'MOVIL', v.autor::uuid
  from public.trabajos t,
       (values (1, 1, '2026-12-18', '00000000-0000-0000-0000-0000000089a1'),
               (2, 8, '2026-12-17', '00000000-0000-0000-0000-0000000089a1'),
               (3, 9, '2026-12-18', '00000000-0000-0000-0000-0000000089a2')) v(k, fila, fecha, autor);

-- ===================== 1. Lo que ya funcionaba =====================
select ok(pg_temp.acredita(1, 1), '1. la línea con su propia recogida sigue acreditada');

-- ===================== 2. Lo que arregla este cambio =====================
select ok(pg_temp.acredita(1, 2), '2. una línea nacida de otra acreditada hereda la procedencia (un salto)');
select ok(pg_temp.acredita(1, 3), '3. la herencia atraviesa una cadena de dos saltos');

-- ===================== 3. Lo que NO debe acreditar =====================
select ok(not pg_temp.acredita(1, 4), '4. línea sin origen y sin recogida: no acreditada');
select ok(not pg_temp.acredita(1, 5), '5. línea cuyo origen tampoco está acreditado: no acreditada');
select ok(not pg_temp.acredita(1, 8), '6. la recogida de otro día no acredita (la fecha sigue contando)');
select ok(not pg_temp.acredita(1, 9), '7. la recogida de otro técnico no acredita (el autor sigue contando)');
select ok(not pg_temp.acredita(2, 1), '8. la salida del otro técnico no acredita esa línea');
select ok(not pg_temp.acredita(2, 2), '9. la herencia no cruza de una salida a otra');

-- ===================== 4. Un bucle no cuelga =====================
select ok(not pg_temp.acredita(1, 6), '10. con origen_fila en bucle responde que no, sin colgarse');
select ok(not pg_temp.acredita(1, 7), '11. el otro extremo del bucle, igual');

-- ===================== 5. La función sigue siendo una y sin abrir permisos =====================
select is((select count(*)::int from pg_proc where proname = 'fn_recogida_fila_de_salida'), 1,
          '12. una sola versión de la función (sin sobrecargas)');

select * from finish();
rollback;
