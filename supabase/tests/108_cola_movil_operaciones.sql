-- A la cola del móvil no le puede faltar ninguna operación (24/12/2026, tras el dictamen R-096 sobre el choque de #595 con
-- #585 y #609: una migración que copiaba entera una versión antigua de fn_movil_ejecutar borraba en silencio operaciones de otros).
-- Se ejecuta con TODAS las migraciones aplicadas: si la última que toque fn_movil_ejecutar o fn_movil_trabajo se deja alguna
-- operación, esta prueba falla y dice cuál.
--   · ¿Añades una operación a la cola? Añádela también a la lista de aquí (las pruebas 1 y 2 lo recuerdan).
--   · ¿Falla porque falta una que no es tuya? Tu migración parte de una definición antigua: parte de la vigente.
-- Además de leer los nombres, se llama de verdad a las dos funciones (un texto en un comentario no vale). Sin argumentos, las
-- operaciones se rechazan por falta de datos; todo termina en ROLLBACK.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

create temp table ops (op text primary key);
insert into ops values
  ('trabajo_abrir'),
  ('trabajo_recoger'),
  ('trabajo_identificar'),
  ('trabajo_recibir'),
  ('trabajo_equipo_terminar'),
  ('trabajo_equipo_situacion'),
  ('trabajo_equipo_intercambiar'),
  ('trabajo_equipo_sustituir'),
  ('trabajo_registrar_resultado'),
  ('trabajo_entregar'),              -- con el medio de la entrega (#595): pruebas 40 a 43
  ('trabajo_terminar'),
  ('trabajo_no_realizado'),
  ('rectificar'),
  ('parada_posponer'),
  ('salida_reordenar'),
  ('recepcion_directa'),             -- #585
  ('trabajo_equipo_diagnosticar'),   -- #609
  ('trabajo_pieza_marcar'),          -- #642
  ('trabajo_pieza_quitar'),
  ('trabajo_entregar_otro'),         -- 01/01/2027
  ('prestamo_recoger'),
  ('aviso_responder');

-- Las operaciones que nombra una función de la cola («when 'a', 'b' then»).
create function pg_temp.nombradas(p regprocedure) returns setof text language sql as $$
  select distinct o[1]
    from pg_catalog.pg_proc f,
         regexp_matches(f.prosrc, 'when ((?:''[a-z_]+''[\s,]*)+)then', 'g') l,
         regexp_matches(l[1], '''([a-z_]+)''', 'g') o
   where f.oid = p $$;
-- true si la función conoce la operación: vale cualquier respuesta menos «Operación del móvil desconocida» (o que no exista la
-- función a la que llama).
create function pg_temp.conoce(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return true;
exception
  when undefined_function then return false;
  when others then return sqlerrm not like 'Operación del móvil desconocida%';
end $$;

-- 1-2. La lista de aquí y la de la base son la misma (ni falta ni sobra ninguna).
select set_eq($$ select pg_temp.nombradas('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)') $$, $$ select op from ops $$,
  '1. fn_movil_ejecutar: exactamente las operaciones de esta lista');
select set_eq($$ select pg_temp.nombradas('public.fn_movil_trabajo(text,jsonb)') $$, $$ select op from ops $$,
  '2. fn_movil_trabajo: exactamente las operaciones de esta lista');

-- 3-5. La comprobación sirve: una operación inventada no se conoce.
select is(pg_temp.conoce($$ select public.fn_movil_ejecutar(gen_random_uuid(), 'operacion_inventada', '{}', null, 'MOVIL') $$), false,
  '3. fn_movil_ejecutar no conoce una operación inventada');
select is(pg_temp.conoce($$ select public.fn_movil_trabajo('operacion_inventada', '{}') $$), false,
  '4. fn_movil_trabajo no conoce una operación inventada');
select is((select count(*)::int from ops), 22, '5. la lista tiene 22 operaciones');

-- 6-39. Una a una, llamando a las dos funciones.
select ok(pg_temp.conoce(format('select public.fn_movil_ejecutar(gen_random_uuid(), %L, ''{}'', null, ''MOVIL'')', op)),
  'fn_movil_ejecutar conoce «' || op || '»') from ops order by op;
select ok(pg_temp.conoce(format('select public.fn_movil_trabajo(%L, ''{}'')', op)),
  'fn_movil_trabajo conoce «' || op || '»') from ops order by op;

-- 40-43. Lo que #595 añade a «trabajo_entregar»: la cola pasa el medio, la agencia y el nº de seguimiento (los rechazos son
-- los de la entrega con medio; si la cola dejara de pasarlos, la respuesta sería la de la prueba 43). Trabajo ficticio 9001.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000a1081');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000a1081', 'Oficina ficticia', 'oficina');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses)
  select '9001-01-01', c.id, 12 from public.centros c join public.clientes cl on cl.id = c.cliente_id where cl.codigo_erp = '9001';
create temp table t as select public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}',
  '00000000-0000-0000-0000-0000000a1081') as id;
create function pg_temp.entregar(p_mas jsonb) returns text language plpgsql as $$
begin
  return public.fn_movil_ejecutar(gen_random_uuid(), 'trabajo_entregar', jsonb_build_object('trabajo_id', (select id from t),
    'fecha', (now() at time zone 'Europe/Madrid')::date, 'filas', jsonb_build_array(0)) || p_mas,
    '00000000-0000-0000-0000-0000000a1081', 'MOVIL')::text;
exception when others then return sqlerrm; end $$;
select is(pg_temp.entregar('{"medio": "PALOMA"}'), 'Medio de entrega no válido: PALOMA (EN_MANO, RECOGE_CLIENTE o MENSAJERIA)',
  '40. la cola pasa el medio');
select is(pg_temp.entregar('{"medio": "EN_MANO", "agencia": "Agencia ficticia"}'),
  'La agencia y el nº de seguimiento solo van en una entrega por mensajería', '41. la cola pasa la agencia');
select is(pg_temp.entregar('{"medio": "EN_MANO", "seguimiento": "SEG-FICT"}'),
  'La agencia y el nº de seguimiento solo van en una entrega por mensajería', '42. la cola pasa el nº de seguimiento');
select is(pg_temp.entregar('{}'), 'Algún equipo ya no se puede entregar (ha cambiado desde que se anotó): 0',
  '43. sin medio (app anterior), como siempre');

select * from finish();
rollback;
