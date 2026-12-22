-- Ensayo MANUAL de la vuelta atrás de la 20261222010000 (encargo 2A, parte 1: traslado y guarda de custodia).
-- Secuencia completa de docs/ANTES_DEL_DICTAMEN.md 1.2: aplicar → operar → revertir → operar → reaplicar → operar → revertir.
-- No lo ejecuta la CI. Solo en una base local desechable con la 20261222010000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222010000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
-- La negativa de la vuelta con un trabajo abierto con equipos trasladados se comprueba al final (en un bloque que captura
-- el error).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9801');
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9802');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e9801', 'Oficina ficticia (ensayo)', 'oficina', true),
  ('00000000-0000-0000-0000-0000000e9802', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '97', 'Centro ficticio 97' from public.clientes where codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 97', 'ENS-97-' || n from public.centros c, generate_series(1, 7) n where c.numero = '97';
create temp table t (n text primary key, v bigint);
create function pg_temp.eq(n int) returns bigint language sql as $$ select id from public.equipos where numero_serie = 'ENS-97-' || n $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0e97-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.ce() returns bigint language sql as $$ select id from public.centros where numero = '97' $$;
create function pg_temp.fila(p_t bigint, p_e bigint) returns bigint language sql as
  $$ select id from public.trabajo_equipos where trabajo_id = p_t and equipo_id = p_e and not anulado $$;
create function pg_temp.op(p_base int, p_eq int) returns void language plpgsql as $$
declare r bigint; m bigint; b bigint;
begin
  -- Operar con la 010000 aplicada: REP, recepción, MTP enlazado (traslado), cierre «Pasa a otro trabajo» y MTP completo.
  r := public.fn_trabajo_abrir(pg_temp.c(p_base), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(p_eq)],
                               '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
  perform public.fn_trabajo_recibir(pg_temp.c(p_base + 1), pg_temp.fila(r, pg_temp.eq(p_eq)), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9801');
  m := public.fn_trabajo_abrir(pg_temp.c(p_base + 2), null, 'MTP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(p_eq)],
                               '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce(), r);
  perform public.fn_trabajo_cerrar(pg_temp.c(p_base + 3), r, null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_equipo_terminar(pg_temp.c(p_base + 4), pg_temp.fila(m, pg_temp.eq(p_eq)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
  -- Decisión 4: una REP cuyo equipo se da de baja en el taller sin reparar (reciclaje con la nota del cliente) y se cierra.
  b := public.fn_trabajo_abrir(pg_temp.c(p_base + 10), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(p_eq + 1)],
                               '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
  perform public.fn_trabajo_recibir(pg_temp.c(p_base + 11), pg_temp.fila(b, pg_temp.eq(p_eq + 1)), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_equipo_baja(pg_temp.c(p_base + 12), pg_temp.eq(p_eq + 1), 'RECICLAJE', 'El cliente acepta (ensayo)', '00000000-0000-0000-0000-0000000e9801');
  perform public.fn_trabajo_cerrar(pg_temp.c(p_base + 13), b, null, '00000000-0000-0000-0000-0000000e9801');
  insert into t values ('rep' || p_base, r), ('mtp' || p_base, m), ('baja' || p_base, b);
end $$;

-- 1. Operar con la migración aplicada.
select pg_temp.op(100, 1);
do $$ begin
  assert (select resuelto from public.trabajo_terminados where trabajo_id = (select v from t where n = 'rep100')) = 'PASA_A_OTRO', 'cierre PASA_A_OTRO';
  assert (select situacion from public.trabajo_equipos where id = pg_temp.fila((select v from t where n = 'mtp100'), pg_temp.eq(1))) = 'TERMINADO', 'MTP terminado';
  assert (select estado from public.trabajos where id = (select v from t where n = 'baja100')) = 'CERRADO', 'REP de la baja cerrada';
  -- P1 del revisor sobre 58644a3: la fila queda marcada como «dado de baja sin reparar» (histórico).
  assert (select baja_sin_reparar_motivo from public.trabajo_equipos where id = pg_temp.fila((select v from t where n = 'baja100'), pg_temp.eq(2))) = 'RECICLAJE', 'marca histórica puesta';
end $$;

-- 2. Revertir (no hay trabajos abiertos con equipos trasladados: la REP está cerrada).
\i supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql
do $$ begin
  assert not exists (select 1 from pg_proc where proname in ('fn_trabajo_trasladar', 'fn_trabajo_traslado_fila', 'fn_trabajo_equipos_guarda_custodia', 'fn_te_custodia')), 'funciones fuera';
  assert not exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia'), 'disparador fuera';
  assert pg_get_viewdef('public.v_pedidos_afectados'::regclass) not like '%TRASLADO DE EQUIPOS%', 'v_pedidos_afectados como en main';
  -- Los datos del traslado se conservan.
  assert (select situacion from public.trabajo_equipos te where te.trabajo_id = (select v from t where n = 'rep100')) = 'TRASLADADO', 'origen TRASLADADO conservado';
  assert (select trasladado_a from public.trabajo_equipos te where te.trabajo_id = (select v from t where n = 'rep100')) is not null, 'enlace conservado';
  assert (select baja_sin_reparar_en from public.trabajo_equipos where id = pg_temp.fila((select v from t where n = 'baja100'), pg_temp.eq(2))) is not null, 'marca histórica conservada';
end $$;

-- 3. Operar con las funciones anteriores: el MTP se entrega y se cierra; vuelve a admitirse el mismo equipo en dos trabajos.
select public.fn_trabajo_registrar_resultado(pg_temp.c(200), (select v from t where n = 'mtp100'), current_date, null, null, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_entregar(pg_temp.c(201), (select v from t where n = 'mtp100'), current_date, null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_cerrar(pg_temp.c(202), (select v from t where n = 'mtp100'), null, '00000000-0000-0000-0000-0000000e9801');
insert into t select 'a', public.fn_trabajo_abrir(pg_temp.c(203), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(3)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
insert into t select 'b', public.fn_trabajo_abrir(pg_temp.c(204), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(3)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
select public.fn_trabajo_recibir(pg_temp.c(205), pg_temp.fila((select v from t where n = 'a'), pg_temp.eq(3)), null, 'OTRO', 'ensayo', '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_recibir(pg_temp.c(206), pg_temp.fila((select v from t where n = 'b'), pg_temp.eq(3)), null, 'OTRO', 'ensayo', '00000000-0000-0000-0000-0000000e9801');

-- 4. Reaplicar encima (columnas y restricciones ya existen) y operar otra vez.
\i supabase/migrations/20261222010000_custodia_traslado.sql
select pg_temp.op(300, 5);
do $$ begin
  assert (select resuelto from public.trabajo_terminados where trabajo_id = (select v from t where n = 'rep300')) = 'PASA_A_OTRO', 'cierre PASA_A_OTRO tras reaplicar';
  -- Lo duplicado de antes no bloquea operar en una de sus filas…
  perform public.fn_trabajo_equipo_terminar(pg_temp.c(351), pg_temp.fila((select v from t where n = 'b'), pg_temp.eq(3)), current_date, null, '00000000-0000-0000-0000-0000000e9801');
  -- …y la guarda vuelve a impedir un tercer trabajo con el equipo en el taller.
  begin
    perform public.fn_trabajo_abrir(pg_temp.c(352), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(3)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
    raise exception 'la guarda no actuó';
  exception when others then
    assert sqlerrm like 'El equipo está en el taller por el trabajo T-%', 'guarda tras reaplicar: ' || sqlerrm;
  end;
end $$;

-- 4a. P1 del revisor sobre 58644a3: la REP cerrada sin resultado antes de la vuelta (marca conservada) sigue sin resultado y
--     sin pedido aunque se vuelva a dar de alta su equipo reciclado.
select public.fn_equipo_alta_de_nuevo(pg_temp.c(370), pg_temp.eq(2), 'Ensayo ficticio', '00000000-0000-0000-0000-0000000e9802');
do $$ begin
  assert (select activo from public.equipos where id = pg_temp.eq(2)), 'equipo de nuevo de alta';
  assert (select cerrable_sin_resultado and bajas_sin_reparar = 1 from public.v_trabajos_progreso where trabajo_id = (select v from t where n = 'baja100')),
    'la REP sigue resuelta como baja sin reparar';
  begin
    perform public.fn_pedidos_contenido(array[(select v from t where n = 'baja100')], current_date);
    raise exception 'el pedido no se rechazó';
  exception when others then
    assert sqlerrm like '%se cierra sin reparar nada%', 'pedido rechazado: ' || sqlerrm;
  end;
end $$;

-- 4b. Decisión 6 (22/12, 10:18): INC → REP. El equipo que se llevó la INC pasa a la REP y la INC se termina como «Pasa a otro
--     trabajo» (su fila TRASLADADO no queda por entregar).
insert into t select 'inc', public.fn_trabajo_abrir(pg_temp.c(360), null, 'INC', 'IDENTIFICADOS', null, null, array[pg_temp.eq(7)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
select public.fn_trabajo_recibir(pg_temp.c(361), pg_temp.fila((select v from t where n = 'inc'), pg_temp.eq(7)), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9801');
insert into t select 'rinc', public.fn_trabajo_abrir(pg_temp.c(362), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(7)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce(), (select v from t where n = 'inc'));
select public.fn_trabajo_terminar(pg_temp.c(363), (select v from t where n = 'inc'), 'Pasa al taller (ensayo)', 'PASA_A_OTRO',
                                  p_autor => '00000000-0000-0000-0000-0000000e9801');
do $$ begin
  assert (select estado from public.trabajos where id = (select v from t where n = 'inc')) = 'CERRADO', 'INC cerrada';
  assert (select resuelto from public.trabajo_terminados where trabajo_id = (select v from t where n = 'inc')) = 'PASA_A_OTRO', 'INC como PASA_A_OTRO';
  assert (select situacion from public.trabajo_equipos where id = pg_temp.fila((select v from t where n = 'rinc'), pg_temp.eq(7))) = 'EN_TALLER', 'equipo en la REP';
end $$;

-- 5. La vuelta se niega con un trabajo abierto con equipos trasladados.
insert into t select 'r4', public.fn_trabajo_abrir(pg_temp.c(400), null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(4)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce());
select public.fn_trabajo_recibir(pg_temp.c(401), pg_temp.fila((select v from t where n = 'r4'), pg_temp.eq(4)), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9801');
select public.fn_trabajo_abrir(pg_temp.c(402), null, 'MTP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(4)], '00000000-0000-0000-0000-0000000e9801', 'OFICINA', pg_temp.ce(), (select v from t where n = 'r4'));
savepoint antes_de_negarse;
\set ON_ERROR_STOP off
\i supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql
\set ON_ERROR_STOP on
rollback to savepoint antes_de_negarse;
do $$ begin
  assert exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia'), 'la vuelta no debía correr';
end $$;

-- 6. Cerrar ese origen y revertir otra vez.
select public.fn_trabajo_cerrar(pg_temp.c(403), (select v from t where n = 'r4'), null, '00000000-0000-0000-0000-0000000e9801');
\i supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql
do $$ begin
  assert not exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia'), 'segunda vuelta';
  assert (select count(*) from public.trabajo_equipos where situacion = 'TRASLADADO') = 4, 'cuatro orígenes trasladados conservados (uno, la INC)';
  assert (select count(*) from public.equipos where numero_serie like 'ENS-97-%' and not activo and baja_motivo = 'RECICLAJE') = 1, 'baja conservada (la otra se deshizo en 4a)';
  assert (select count(*) from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
           where e.numero_serie like 'ENS-97-%' and te.baja_sin_reparar_en is not null) = 2, 'las dos marcas históricas conservadas';
  assert position('rectifica primero ese servicio' in pg_get_functiondef('public.fn_equipo_alta_de_nuevo(uuid,bigint,text,uuid,text)'::regprocedure)) = 0,
    'fn_equipo_alta_de_nuevo vuelve a la de #576';
end $$;
select 'ENSAYO OK' as resultado;
rollback;
