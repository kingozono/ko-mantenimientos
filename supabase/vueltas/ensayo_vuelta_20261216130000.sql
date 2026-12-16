-- Ensayo MANUAL de la vuelta atrás de la 20261216130000 CON DATOS REALES DE FUNCIONES (BD-16). No lo ejecuta la CI. Solo en una base local desechable con la 130000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261216130000.sql   (desde la raíz del repositorio)
-- Recorrido: recibir y terminar equipos de un trabajo del centro con las funciones reales; la vuelta tiene que NEGARSE mientras la custodia dependa de recibido_en
-- (el error que sale una vez es el esperado); después se entrega, la vuelta se ejecuta y se comprueba que respalda las marcas y deja el esquema como antes.
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Los ERROR «No se puede volver atrás» y los «transaction is aborted» que le siguen en la primera vuelta son lo esperado (ON_ERROR_STOP se apaga solo ahí).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e4001');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e4001', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '72', 'Centro ficticio 72' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select '9001-72-01', id, 12, 'CANTIDAD', 3, 'ACTIVO', 'CENTRO' from public.centros where numero = '72';
create temp table e (n text primary key, v bigint);
insert into e select 'mto', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e4101', '9001-72-01', 'MTO', 'CANTIDAD', 3, null, '{}', '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
select public.fn_trabajo_recibir('00000000-0000-0000-0000-0000000e4102', (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto')), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e4103', (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado), date '2026-12-16', 2, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
do $$ begin
  if (select count(*) from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado and recibido_en is not null) <> 2 then raise exception 'ENSAYO FALLA: las dos filas tenían que llevar la marca'; end if;
end $$;
-- 1) Con la custodia pendiente la vuelta se niega (el ERROR siguiente es el esperado)
\set ON_ERROR_STOP off
savepoint antes_vuelta;
\i supabase/vueltas/vuelta_20261216130000_recibir_trabajo_en_centro.sql
rollback to savepoint antes_vuelta;
\set ON_ERROR_STOP on
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'trabajo_equipos' and column_name = 'recibido_en') then raise exception 'ENSAYO FALLA: la vuelta quitó la columna aun con custodia pendiente'; end if;
  if exists (select 1 from information_schema.tables where table_name = 'respaldo_vuelta_130000_recibido') then raise exception 'ENSAYO FALLA: la vuelta dejó rastro al negarse'; end if;
  raise notice 'ENSAYO OK (1/2): la vuelta se negó con custodia pendiente y no dejó nada';
end $$;
-- 2) Se entrega lo terminado (procedimiento real; la unidad que sigue en el taller se bloquea sola, no depende de la marca) y la vuelta ya se puede ejecutar
select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000e4104', (select v from e where n = 'mto'), date '2026-12-16', null, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
\i supabase/vueltas/vuelta_20261216130000_recibir_trabajo_en_centro.sql
do $$ begin
  if exists (select 1 from information_schema.columns where table_name = 'trabajo_equipos' and column_name = 'recibido_en') then raise exception 'ENSAYO FALLA: la columna sigue'; end if;
  if (select count(*) from public.respaldo_vuelta_130000_recibido where trabajo_id = (select v from e where n = 'mto')) <> 2 then raise exception 'ENSAYO FALLA: no respaldó las dos marcas'; end if;
  if exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_custodia') or to_regproc('public.fn_trabajo_equipos_custodia') is not null then raise exception 'ENSAYO FALLA: queda el disparador de custodia'; end if;
  if (select coalesce(sum(cantidad), 0) from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado) <> 3 or (select coalesce(sum(cantidad), 0) from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado and situacion = 'ENTREGADO') <> 2 then raise exception 'ENSAYO FALLA: las cantidades no se conservan'; end if;
  raise notice 'ENSAYO OK (2/2): entregadas las 2 terminadas, la vuelta respalda las 2 marcas, quita columna y disparador y conserva las cantidades';
end $$;
rollback;
