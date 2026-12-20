-- F-19 · La procedencia se hereda por la cadena origen_fila. Solo datos ficticios (cliente 9001).
--
-- Al identificar un equipo, un disparador parte el bloque: nace una línea nueva que apunta a la que
-- la originó. La recogida se queda en la línea DE ORIGEN. Antes de este cambio, la línea nueva no la
-- acreditaba ninguna salida, y al cerrarla esas líneas no entraban al taller.
--
-- Todo el escenario se construye con identificadores capturados al crearlo: ninguna comprobación
-- mira tablas enteras ni elige filas por su posición global, para que el seed autorizado y otros
-- escenarios sintéticos no puedan cambiar lo que esta prueba comprueba.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Si la cadena entrara en bucle, la prueba colgaría. Con tope, falla en seguida y se ve.
set local statement_timeout = '15s';

-- ===================== Identificadores del escenario =====================
create temp table ids (clave text primary key, valor bigint);
grant all on ids to public;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000089a1'), ('00000000-0000-0000-0000-0000000089a2');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000089a1', 'Tecnico ficticio uno', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000089a2', 'Tecnico ficticio dos', 'tecnico', true);

with nuevo as (
  insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio') returning id)
insert into ids (clave, valor) select 'cliente', id from nuevo;

with nuevo as (
  insert into public.centros (cliente_id, numero, nombre)
  select valor, '89', 'Centro ficticio 89' from ids where clave = 'cliente' returning id)
insert into ids (clave, valor) select 'centro', id from nuevo;

insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-89-01', valor, 12, 'SIN_CANTIDAD', 'ACTIVO' from ids where clave = 'centro';

-- Dos salidas del mismo día, cada una con su técnico: sirven para comprobar que la herencia no
-- cruza de una salida a otra. Se capturan sus identificadores: no se eligen por orden global.
with nueva as (
  insert into public.salidas (fecha, estado, tecnico_id)
  values (date '2026-03-02', 'CONFIRMADA', '00000000-0000-0000-0000-0000000089a1') returning id)
insert into ids (clave, valor) select 'salida1', id from nueva;

with nueva as (
  insert into public.salidas (fecha, estado, tecnico_id)
  values (date '2026-03-02', 'CONFIRMADA', '00000000-0000-0000-0000-0000000089a2') returning id)
insert into ids (clave, valor) select 'salida2', id from nueva;

with nuevo as (
  insert into public.trabajos (plan_id, tipo, estado, donde_se_hace, centro_id)
  select '9001-89-01', 'MANTENIMIENTO', 'ABIERTO', 'TALLER', valor from ids where clave = 'centro'
  returning id)
insert into ids (clave, valor) select 'trabajo', id from nuevo;

-- ===================== Las nueve líneas del escenario corto =====================
-- Se encadenan a mano para probar la función sola, sin depender de todo el camino de identificar.
create temp table f (n int primary key, id bigint);
grant all on f to public;

with nuevas as (
  insert into public.trabajo_equipos (trabajo_id, cantidad, situacion)
  select i.valor, 1, 'RECOGIDO' from ids i, generate_series(1, 9) where i.clave = 'trabajo'
  returning id)
insert into f (n, id) select row_number() over (order by id), id from nuevas;

-- Los parámetros llevan prefijo: con el mismo nombre que la columna, «where f.n = n» se lee como
-- «f.n = f.n» y devuelve siempre la primera fila.
create function pg_temp.fila(p_n int) returns bigint language sql as $$ select id from f where f.n = p_n $$;
create function pg_temp.salida(p_n int) returns bigint language sql as $$
  select valor from ids where ids.clave = 'salida' || p_n $$;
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

-- ===================== Una cadena larga, de 59 saltos =====================
-- Comprueba que la función recorre la cadena ENTERA. Con un tope de saltos, la última línea perdería
-- su procedencia en silencio y volvería el defecto que esta migración corrige. Nada en el esquema
-- impide una cadena así: no hay ninguna restricción sobre la longitud de origen_fila.
create temp table g (n int primary key, id bigint);
grant all on g to public;

with nuevas as (
  insert into public.trabajo_equipos (trabajo_id, cantidad, situacion)
  select i.valor, 1, 'RECOGIDO' from ids i, generate_series(1, 60) where i.clave = 'trabajo'
  returning id)
insert into g (n, id) select row_number() over (order by id), id from nuevas;

update public.trabajo_equipos te
   set origen_fila = ant.id
  from g actual join g ant on ant.n = actual.n - 1
 where te.id = actual.id;

create function pg_temp.larga(p_n int) returns bigint language sql as $$ select id from g where g.n = p_n $$;

-- ===================== Recogidas registradas =====================
-- La 1 es la buena: mismo día que la salida y firmada por su técnico. La 8 lleva otra fecha y la 9
-- otro autor: ninguna de las dos acredita. La cuarta acredita el primer eslabón de la cadena larga.
insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
select ('00000000-0000-0000-0000-00000089000' || v.k)::uuid, 'trabajo_recoger', 'trabajos', i.valor::text,
       jsonb_build_object('fecha', v.fecha, 'equipos', jsonb_build_array(jsonb_build_object('fila', v.fila))),
       'MOVIL', v.autor::uuid
  from ids i,
       (values (1, pg_temp.fila(1), '2026-03-02', '00000000-0000-0000-0000-0000000089a1'),
               (2, pg_temp.fila(8), '2026-03-01', '00000000-0000-0000-0000-0000000089a1'),
               (3, pg_temp.fila(9), '2026-03-02', '00000000-0000-0000-0000-0000000089a2'),
               (4, pg_temp.larga(1), '2026-03-02', '00000000-0000-0000-0000-0000000089a1')) v(k, fila, fecha, autor)
 where i.clave = 'trabajo';

-- ===================== Una parada, para que la vista pueda distinguir =====================
-- v_recogidos_sin_salida solo descarta una línea si hay una parada de RECOGIDA de una salida en
-- curso que la vaya a traer. Sin parada, la vista no puede distinguir nada y todas las líneas
-- recogidas aparecerían: por eso el escenario necesita una.
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
select (select valor from ids where clave = 'salida1'), '9001-89-01',
       (select valor from ids where clave = 'trabajo'), 1, 'RECOGIDA', 'PENDIENTE';

-- ¿Aparece esta línea en la vista como recogida sin salida?
create function pg_temp.en_vista(p_fila int) returns boolean language sql as $$
  select exists (select 1 from public.v_recogidos_sin_salida v
                  where v.trabajo_equipo_id = pg_temp.fila(p_fila)) $$;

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

-- ===================== 5. Una cadena larga no se trunca =====================
select ok(public.fn_recogida_fila_de_salida(pg_temp.salida(1), pg_temp.larga(60)),
          '12. una cadena de 59 saltos conserva su procedencia (sin tope que la trunque)');

-- ===================== 6. La función sigue siendo una y sin abrir permisos =====================
select is((select count(*)::int from pg_proc where proname = 'fn_recogida_fila_de_salida'), 1,
          '13. una sola versión de la función (sin sobrecargas)');

-- ===================== 7. La vista usa la MISMA regla que el cierre =====================
-- Esto es lo que pedía el P1 del dictamen: la vista comprobaba la pertenencia en línea y no seguía
-- la cadena, así que una línea descendiente podía quedar acreditada al cerrar la salida y a la vez
-- aparecer aquí como recogida sin salida. La que falla al reponer la vista anterior es la 15: las
-- otras dos pasan con las dos versiones y están para que la 15 no pase por no mirar nada.
select ok(not pg_temp.en_vista(1),
          '14. la línea con su propia recogida no aparece como recogida sin salida');
select ok(not pg_temp.en_vista(2),
          '15. la línea nacida de otra acreditada TAMPOCO aparece: la vista hereda la procedencia');
select ok(pg_temp.en_vista(4),
          '16. la línea sin recogida en ningún eslabón sí aparece: la vista sigue detectando lo que debe');

-- La regla está escrita dos veces: en la función (que usa el cierre de salida) y dentro de la vista
-- (que no puede llamarla, porque es security_invoker y la función es interna; ver 007). El riesgo de
-- eso es que las dos se separen, así que esta prueba comprueba que DICEN LO MISMO en todos los casos
-- del escenario. Si alguien cambia una y olvida la otra, se queja aquí.
select is(
  (select count(*)::int from f
    where pg_temp.acredita(1, f.n)
       <> not exists (select 1 from public.v_recogidos_sin_salida v where v.trabajo_equipo_id = f.id)),
  0, '17. la vista y la función coinciden en las nueve líneas del escenario');

select * from finish();
rollback;
