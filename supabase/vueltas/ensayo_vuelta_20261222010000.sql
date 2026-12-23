-- Ensayo MANUAL de la vuelta atrás de la 20261222010000 (encargo 2A, parte 1: traslado y guarda de custodia).
-- Secuencia completa de docs/ANTES_DEL_DICTAMEN.md 1.2: aplicar → operar → revertir → operar → reaplicar → operar → revertir.
-- No lo ejecuta la CI. Solo en una base local desechable con la 20261222010000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222010000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
--
-- P1 del revisor sobre c61ea70: la vuelta se NIEGA si existe cualquier fila con una baja sin reparar o un traslado
-- registrado (de un trabajo abierto o cerrado), porque las funciones anteriores facturarían esos equipos sin servicio. El
-- ensayo lo comprueba capturando el MENSAJE de la negativa (no basta con que falle), y comprueba que tras la negativa todo
-- sigue como estaba: la protección de facturación sigue en vigor. Y, DURANTE EL ESTADO REVERTIDO, que no puede nacer una
-- reparación sin resultado ni una mixta (con un equipo dado de baja sin reparar): las funciones anteriores no dejan dar de
-- baja el equipo en el taller ni cerrar la REP con él sin entregar, y no hay traslado.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9801');
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9802');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e9801', 'Oficina ficticia (ensayo)', 'oficina', true),
  ('00000000-0000-0000-0000-0000000e9802', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '97', 'Centro ficticio 97' from public.clientes where codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 97', 'ENS-97-' || n from public.centros c, generate_series(1, 20) n where c.numero = '97';
create temp table t (n text primary key, v bigint);
create temp table neg (k text primary key, m text);  -- mensaje de cada negativa de la vuelta
create function pg_temp.eq(n int) returns bigint language sql as $$ select id from public.equipos where numero_serie = 'ENS-97-' || n $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0e97-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.ce() returns bigint language sql as $$ select id from public.centros where numero = '97' $$;
create function pg_temp.v(p text) returns bigint language sql as $$ select v from t where n = p $$;
create function pg_temp.fila(p_t bigint, p_e bigint) returns bigint language sql as
  $$ select id from public.trabajo_equipos where trabajo_id = p_t and equipo_id = p_e and not anulado $$;
-- Ejecuta un SQL (también un script entero, varias sentencias) y devuelve el mensaje de error, o null si no falla. El error
-- deshace solo lo que hizo ese SQL (subtransacción del bloque).
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.hay_migracion() returns boolean language sql as
  $$ select exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia')
        and exists (select 1 from pg_proc where proname = 'fn_trabajo_trasladar') $$;
create function pg_temp.rep(p_clave int, p_eqs int[]) returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.c(p_clave), null, 'REP', 'IDENTIFICADOS', null, null,
                                 (select array_agg(pg_temp.eq(x)) from unnest(p_eqs) x),
                                 '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce()) $$;
create function pg_temp.recibir(p_clave int, p_t bigint, p_eq int) returns void language sql as $$
  select public.fn_trabajo_recibir(pg_temp.c(p_clave), pg_temp.fila(p_t, pg_temp.eq(p_eq)), null, 'CLIENTE_EN_PERSONA', null,
                                   '00000000-0000-0000-0000-0000000e9801') $$;
-- Una REP normal, completa: recibir, reparar, resultado, entregar y cerrar. No deja ningún histórico de la migración.
create function pg_temp.op_limpio(p_base int, p_eq int) returns bigint language plpgsql as $$
declare r bigint;
begin
  r := pg_temp.rep(p_base, array[p_eq]);
  perform pg_temp.recibir(p_base + 1, r, p_eq);
  perform public.fn_trabajo_equipo_terminar(pg_temp.c(p_base + 2), pg_temp.fila(r, pg_temp.eq(p_eq)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_registrar_resultado(pg_temp.c(p_base + 3), r, current_date, null, null, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_entregar(pg_temp.c(p_base + 4), r, current_date, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_cerrar(pg_temp.c(p_base + 5), r, null, '00000000-0000-0000-0000-0000000e9801');
  return r;
end $$;
-- Con la migración aplicada, deja los tres históricos que la vuelta no puede tolerar (equipos p_eq … p_eq + 3):
--   tras<base>: REP cuyo equipo pasa a un MTP (traslado) y se cierra «Pasa a otro trabajo»;
--   sin<base>:  REP sin resultado (su único equipo se da de baja en el taller sin reparar) y cerrada;
--   mix<base>:  REP mixta (un equipo reparado, otro dado de baja sin reparar), entregada y cerrada.
create function pg_temp.op_historico(p_base int, p_eq int) returns void language plpgsql as $$
declare r bigint; m bigint; b bigint; x bigint;
begin
  r := pg_temp.rep(p_base, array[p_eq]);
  perform pg_temp.recibir(p_base + 1, r, p_eq);
  m := public.fn_trabajo_abrir(pg_temp.c(p_base + 2), null, 'MTP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(p_eq)],
                               '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce(), r);
  perform public.fn_trabajo_cerrar(pg_temp.c(p_base + 3), r, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_equipo_terminar(pg_temp.c(p_base + 4), pg_temp.fila(m, pg_temp.eq(p_eq)), current_date, null, '00000000-0000-0000-0000-0000000e9801');

  b := pg_temp.rep(p_base + 10, array[p_eq + 1]);
  perform pg_temp.recibir(p_base + 11, b, p_eq + 1);
  perform public.fn_equipo_baja(pg_temp.c(p_base + 12), pg_temp.eq(p_eq + 1), 'RECICLAJE', 'El cliente acepta (ensayo)', '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_cerrar(pg_temp.c(p_base + 13), b, null, '00000000-0000-0000-0000-0000000e9801');

  x := pg_temp.rep(p_base + 20, array[p_eq + 2, p_eq + 3]);
  perform pg_temp.recibir(p_base + 21, x, p_eq + 2);
  perform pg_temp.recibir(p_base + 22, x, p_eq + 3);
  perform public.fn_trabajo_equipo_terminar(pg_temp.c(p_base + 23), pg_temp.fila(x, pg_temp.eq(p_eq + 2)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_equipo_baja(pg_temp.c(p_base + 24), pg_temp.eq(p_eq + 3), 'RECICLAJE', 'El cliente acepta (ensayo)', '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_registrar_resultado(pg_temp.c(p_base + 25), x, current_date, null, null, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_entregar(pg_temp.c(p_base + 26), x, current_date, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_cerrar(pg_temp.c(p_base + 27), x, null, '00000000-0000-0000-0000-0000000e9801');
  insert into t values ('tras' || p_base, r), ('mtp' || p_base, m), ('sin' || p_base, b), ('mix' || p_base, x);
end $$;
-- La protección de facturación de esos históricos (con la migración aplicada).
create function pg_temp.proteccion_en_vigor(p_base int) returns void language plpgsql as $$
begin
  assert pg_temp.intentar(format('select public.fn_pedidos_contenido(array[%s]::bigint[], current_date)', pg_temp.v('sin' || p_base)))
         like '%se cierra sin reparar nada%', 'REP sin resultado: sin pedido';
  assert pg_temp.intentar(format('select public.fn_pedidos_contenido(array[%s]::bigint[], current_date)', pg_temp.v('tras' || p_base)))
         like '%se cierra sin reparar nada%', 'REP trasladada: sin pedido';
  assert public.fn_pedidos_contenido(array[pg_temp.v('mix' || p_base)], current_date) like '%Reparación equipos de ozono%;100;0%',
         'REP mixta: el pedido lleva solo el reparado';
end $$;

-- La vuelta lleva su propia transacción (begin; … commit;). Aquí todo va dentro de la transacción del ensayo, así que se
-- usa su texto sin esas dos líneas (y solo esas: se comprueba que hay exactamente una de cada, la primera y la última
-- sentencia) y se ejecuta con pg_temp.intentar: atómico igual, y deja leer el mensaje de la negativa. La espera ante una
-- baja o un traslado sin confirmar, con dos sesiones, la prueba ensayo_concurrencia_20261222010000.py.
\set lineas_tx `grep -c -x -e 'begin;' -e 'commit;' supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql`
\set primera `grep -v -e '^--' -e '^$' supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql | head -1`
\set ultima `grep -v -e '^--' -e '^$' supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql | tail -1`
select (:'lineas_tx' = '2' and :'primera' = 'begin;' and :'ultima' = 'commit;') as tx_ok \gset
\if :tx_ok
\else
  \echo 'La vuelta no empieza por begin; y termina en commit;'
  select 1/0;
\endif
\set vuelta `grep -v -x -e 'begin;' -e 'commit;' supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql`

-- 1. Operar con la migración aplicada, sin histórico: una REP completa y la guarda de custodia.
insert into t values ('limpia100', pg_temp.op_limpio(100, 1));
insert into t values ('g', pg_temp.rep(110, array[2]));
select pg_temp.recibir(111, pg_temp.v('g'), 2);
do $$ begin
  assert (select estado from public.trabajos where id = pg_temp.v('limpia100')) = 'CERRADO', 'REP completa cerrada';
  assert pg_temp.intentar($q$ select pg_temp.rep(112, array[2]) $q$) like 'El equipo está en el taller por el trabajo T-%', 'guarda de custodia';
end $$;

-- 1a. Con histórico (REP trasladada, REP sin resultado y REP mixta, todas CERRADAS), la vuelta se niega con su mensaje y
--     todo sigue igual: funciones de la migración y protección de facturación.
savepoint con_historico;
select pg_temp.op_historico(150, 3);
select pg_temp.proteccion_en_vigor(150);
insert into neg values ('1a', pg_temp.intentar(:'vuelta'));
do $$ begin
  assert (select m from neg where k = '1a') like 'Vuelta atrás detenida: 4 trabajo(s) con equipos dados de baja sin reparar o trasladados (T-%',
         'negativa con histórico cerrado: ' || (select m from neg where k = '1a');
  assert pg_temp.hay_migracion(), 'la vuelta no debía correr';
end $$;
select pg_temp.proteccion_en_vigor(150);

-- 1b. Basta UNA fila: una sola REP sin resultado, cerrada (y, más abajo, la misma situación con la REP aún abierta).
rollback to savepoint con_historico;
savepoint una_fila;
insert into t values ('sola', pg_temp.rep(160, array[7]));
select pg_temp.recibir(161, pg_temp.v('sola'), 7);
select public.fn_equipo_baja(pg_temp.c(162), pg_temp.eq(7), 'RECICLAJE', 'El cliente acepta (ensayo)', '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_cerrar(pg_temp.c(163), pg_temp.v('sola'), null, '00000000-0000-0000-0000-0000000e9801');
insert into neg values ('1b_cerrada', pg_temp.intentar(:'vuelta'));
do $$ begin
  assert (select m from neg where k = '1b_cerrada') like 'Vuelta atrás detenida: 1 trabajo(s)%', 'negativa con una REP sin resultado: ' || (select m from neg where k = '1b_cerrada');
  assert pg_temp.hay_migracion(), 'la vuelta no debía correr (REP sin resultado)';
end $$;
rollback to savepoint una_fila;
-- …y aunque la fila esté en un trabajo ABIERTO (equipo dado de baja en el taller, REP sin cerrar).
insert into t values ('abierta', pg_temp.rep(170, array[8]));
select pg_temp.recibir(171, pg_temp.v('abierta'), 8);
select public.fn_equipo_baja(pg_temp.c(172), pg_temp.eq(8), 'RECICLAJE', 'El cliente acepta (ensayo)', '00000000-0000-0000-0000-0000000e9801');
insert into neg values ('1b_abierta', pg_temp.intentar(:'vuelta'));
do $$ begin
  assert (select m from neg where k = '1b_abierta') like 'Vuelta atrás detenida: 1 trabajo(s)%', 'negativa con la REP abierta: ' || (select m from neg where k = '1b_abierta');
  assert pg_temp.hay_migracion(), 'la vuelta no debía correr (REP abierta)';
end $$;
rollback to savepoint una_fila;
release savepoint una_fila;
release savepoint con_historico;

-- 2. Revertir: no hay histórico (lo de 1a/1b se deshizo).
do $$ begin
  assert not exists (select 1 from public.trabajo_equipos where baja_sin_reparar_en is not null or situacion = 'TRASLADADO'
                     or trasladado_a is not null or traslado_de is not null), 'sin histórico antes de revertir';
end $$;
insert into neg values ('vuelta_ok_1', pg_temp.intentar(:'vuelta'));
do $$ begin assert (select m from neg where k = 'vuelta_ok_1') is null, 'la vuelta debía correr: ' || (select m from neg where k = 'vuelta_ok_1'); end $$;
do $$ begin
  assert not exists (select 1 from pg_proc where proname in ('fn_trabajo_trasladar', 'fn_trabajo_traslado_fila', 'fn_trabajo_equipos_guarda_custodia', 'fn_te_custodia', 'fn_equipo_baja_en_taller')), 'funciones fuera';
  assert not exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia'), 'disparador fuera';
  assert pg_get_viewdef('public.v_pedidos_afectados'::regclass) not like '%TRASLADO DE EQUIPOS%', 'v_pedidos_afectados como en main';
  assert position('se cierra sin reparar nada' in pg_get_functiondef('public.fn_pedidos_contenido(bigint[],date,text,integer)'::regprocedure)) = 0,
    'fn_pedidos_contenido vuelve a la anterior';
end $$;

-- 3. Operar con las funciones anteriores (estado REVERTIDO).
-- 3a. Reparación sin resultado: el equipo en el taller no se puede dar de baja mientras su REP esté abierta, ni la REP
--     cerrarse sin entregarlo. No nace ninguna REP cerrada sin servicio.
insert into t values ('rsin', pg_temp.rep(200, array[9]));
select pg_temp.recibir(201, pg_temp.v('rsin'), 9);
do $$ begin
  assert pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L, %L, %L)', pg_temp.c(202), pg_temp.eq(9), 'RECICLAJE', 'ensayo',
                                 '00000000-0000-0000-0000-0000000e9801')) is not null, 'revertido: la baja en el taller se rechaza';
  assert (select activo from public.equipos where id = pg_temp.eq(9)), 'revertido: el equipo sigue de alta';
  assert pg_temp.intentar(format('select public.fn_trabajo_cerrar(%L, %s, null, %L)', pg_temp.c(203), pg_temp.v('rsin'),
                                 '00000000-0000-0000-0000-0000000e9801')) is not null, 'revertido: la REP sin resultado no se cierra';
  assert (select estado from public.trabajos where id = pg_temp.v('rsin')) = 'ABIERTO', 'revertido: la REP sigue abierta';
end $$;
-- 3b. Reparación mixta: un equipo reparado y el otro sin reparar. Tampoco se da de baja el segundo ni se cierra la REP con
--     él pendiente; solo se cierra entregando los dos, y entonces el pedido lleva los dos (ambos con servicio).
insert into t values ('rmix', pg_temp.rep(210, array[10, 11]));
select pg_temp.recibir(211, pg_temp.v('rmix'), 10);
select pg_temp.recibir(212, pg_temp.v('rmix'), 11);
select public.fn_trabajo_equipo_terminar(pg_temp.c(213), pg_temp.fila(pg_temp.v('rmix'), pg_temp.eq(10)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_registrar_resultado(pg_temp.c(214), pg_temp.v('rmix'), current_date, null, null, null, '00000000-0000-0000-0000-0000000e9801');
do $$ begin
  assert pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L, %L, %L)', pg_temp.c(215), pg_temp.eq(11), 'RECICLAJE', 'ensayo',
                                 '00000000-0000-0000-0000-0000000e9801')) is not null, 'revertido: la baja del segundo equipo se rechaza';
  assert pg_temp.intentar(format('select public.fn_trabajo_entregar(%L, %s, current_date, null, %L)', pg_temp.c(216), pg_temp.v('rmix'),
                                 '00000000-0000-0000-0000-0000000e9801')) is null, 'revertido: se entrega lo reparado';
  assert pg_temp.intentar(format('select public.fn_trabajo_cerrar(%L, %s, null, %L)', pg_temp.c(217), pg_temp.v('rmix'),
                                 '00000000-0000-0000-0000-0000000e9801')) is not null, 'revertido: la REP mixta no se cierra con un equipo pendiente';
end $$;
select public.fn_trabajo_equipo_terminar(pg_temp.c(218), pg_temp.fila(pg_temp.v('rmix'), pg_temp.eq(11)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_registrar_resultado(pg_temp.c(221), pg_temp.v('rmix'), current_date, null, null, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_entregar(pg_temp.c(219), pg_temp.v('rmix'), current_date, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_cerrar(pg_temp.c(220), pg_temp.v('rmix'), null, '00000000-0000-0000-0000-0000000e9801');
do $$ begin
  assert (select count(*) from public.trabajo_equipos where trabajo_id = pg_temp.v('rmix') and situacion = 'ENTREGADO' and terminado_en is not null) = 2,
    'revertido: la mixta se cierra solo con los dos reparados y entregados';
  assert public.fn_pedidos_contenido(array[pg_temp.v('rmix')], current_date) like '%Reparación equipos de ozono%;200;0%',
    'revertido: el pedido lleva los dos, ambos con servicio';
  -- Sin traslado (la función ya no existe) y ninguna fila con histórico: nada que la versión revertida pueda facturar sin servicio.
  assert pg_temp.intentar('select public.fn_trabajo_trasladar(null, null, null, null, null, null)') like '%does not exist%', 'revertido: sin traslado';
  assert not exists (select 1 from public.trabajo_equipos where baja_sin_reparar_en is not null or situacion = 'TRASLADADO'
                     or trasladado_a is not null or traslado_de is not null), 'revertido: sin histórico';
end $$;
-- 3c. Vuelve a admitirse el mismo equipo en dos trabajos (protección que se pierde, documentada).
insert into t select 'a', pg_temp.rep(230, array[12]);
insert into t select 'b', pg_temp.rep(231, array[12]);
select pg_temp.recibir(232, pg_temp.v('a'), 12);
select pg_temp.recibir(233, pg_temp.v('b'), 12);
-- 3d. La REP abierta antes de revertir se completa con las funciones anteriores.
select public.fn_trabajo_equipo_terminar(pg_temp.c(234), pg_temp.fila(pg_temp.v('g'), pg_temp.eq(2)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_registrar_resultado(pg_temp.c(235), pg_temp.v('g'), current_date, null, null, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_entregar(pg_temp.c(236), pg_temp.v('g'), current_date, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_cerrar(pg_temp.c(237), pg_temp.v('g'), null, '00000000-0000-0000-0000-0000000e9801');

-- 4. Reaplicar encima (columnas y restricciones ya existen) y operar otra vez.
\i supabase/migrations/20261222010000_custodia_traslado.sql
insert into t values ('limpia300', pg_temp.op_limpio(300, 13));
do $$ begin
  assert pg_temp.hay_migracion(), 'migración reaplicada';
  -- Lo duplicado de antes no bloquea operar en una de sus filas…
  perform public.fn_trabajo_equipo_terminar(pg_temp.c(351), pg_temp.fila(pg_temp.v('b'), pg_temp.eq(12)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
  -- …y la guarda vuelve a impedir un tercer trabajo con el equipo en el taller.
  assert pg_temp.intentar($q$ select pg_temp.rep(352, array[12]) $q$) like 'El equipo está en el taller por el trabajo T-%', 'guarda tras reaplicar';
end $$;

-- 4a. Con la migración reaplicada vuelve a funcionar todo lo suyo (en un punto de guardado, para poder revertir al final):
--     traslado, REP sin resultado, REP mixta, volver a dar de alta un reciclado e INC → REP.
savepoint reaplicada;
select pg_temp.op_historico(400, 14);
select pg_temp.proteccion_en_vigor(400);
select public.fn_equipo_alta_de_nuevo(pg_temp.c(440), pg_temp.eq(15), 'Ensayo ficticio', '00000000-0000-0000-0000-0000000e9802');
do $$ begin
  assert (select activo from public.equipos where id = pg_temp.eq(15)), 'equipo de nuevo de alta';
  assert (select cerrable_sin_resultado and bajas_sin_reparar = 1 from public.v_trabajos_progreso where trabajo_id = pg_temp.v('sin400')),
    'la REP sigue resuelta como baja sin reparar';
end $$;
select pg_temp.proteccion_en_vigor(400);
-- Decisión 6 (22/12, 10:18): INC → REP. El equipo que se llevó la INC pasa a la REP y la INC se termina como «Pasa a otro
-- trabajo» (su fila TRASLADADO no queda por entregar).
insert into t select 'inc', public.fn_trabajo_abrir(pg_temp.c(460), null, 'INC', 'IDENTIFICADOS', null, null, array[pg_temp.eq(18)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
select pg_temp.recibir(461, pg_temp.v('inc'), 18);
insert into t select 'rinc', public.fn_trabajo_abrir(pg_temp.c(462), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(18)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce(), pg_temp.v('inc'));
select public.fn_trabajo_terminar(pg_temp.c(463), pg_temp.v('inc'), 'Pasa al taller (ensayo)', 'PASA_A_OTRO',
                                  p_autor => '00000000-0000-0000-0000-0000000e9801');
do $$ begin
  assert (select estado from public.trabajos where id = pg_temp.v('inc')) = 'CERRADO', 'INC cerrada';
  assert (select resuelto from public.trabajo_terminados where trabajo_id = pg_temp.v('inc')) = 'PASA_A_OTRO', 'INC como PASA_A_OTRO';
  assert (select situacion from public.trabajo_equipos where id = pg_temp.fila(pg_temp.v('rinc'), pg_temp.eq(18))) = 'EN_TALLER', 'equipo en la REP';
end $$;
-- 4b. La vuelta se niega (se comprueba el mensaje) y la protección sigue en vigor.
insert into neg values ('4b', pg_temp.intentar(:'vuelta'));
do $$ begin
  assert (select m from neg where k = '4b') like 'Vuelta atrás detenida: % trabajo(s) con equipos dados de baja sin reparar o trasladados (T-%',
         'negativa tras reaplicar: ' || (select m from neg where k = '4b');
  assert pg_temp.hay_migracion(), 'la vuelta no debía correr tras reaplicar';
end $$;
select pg_temp.proteccion_en_vigor(400);
rollback to savepoint reaplicada;
release savepoint reaplicada;

-- 5. Sin histórico, revertir otra vez.
insert into neg values ('vuelta_ok_2', pg_temp.intentar(:'vuelta'));
do $$ begin assert (select m from neg where k = 'vuelta_ok_2') is null, 'la vuelta debía correr: ' || (select m from neg where k = 'vuelta_ok_2'); end $$;
do $$ begin
  assert not pg_temp.hay_migracion(), 'segunda vuelta';
  assert not exists (select 1 from public.trabajo_equipos where baja_sin_reparar_en is not null or situacion = 'TRASLADADO'
                     or trasladado_a is not null or traslado_de is not null), 'sin histórico tras la segunda vuelta';
  assert (select count(*) from public.trabajos w join public.trabajo_equipos te on te.trabajo_id = w.id
           where w.id in (pg_temp.v('limpia100'), pg_temp.v('limpia300'), pg_temp.v('rmix'), pg_temp.v('g')) and w.estado = 'CERRADO'
             and te.situacion = 'ENTREGADO') = 5, 'los trabajos completos se conservan';
  assert position('rectifica primero ese servicio' in pg_get_functiondef('public.fn_equipo_alta_de_nuevo(uuid,bigint,text,uuid,text)'::regprocedure)) = 0,
    'fn_equipo_alta_de_nuevo vuelve a la de #576';
end $$;
select 'ENSAYO OK' as resultado;
rollback;
