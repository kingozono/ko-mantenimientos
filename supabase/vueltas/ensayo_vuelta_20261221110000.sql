-- Ensayo MANUAL de la vuelta atrás de la 20261221110000 con datos creados por las FUNCIONES REALES (BD-16). No lo ejecuta la CI.
-- Solo en una base local desechable con la 20261221110000 aplicada, desde la raíz del repositorio:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261221110000.sql
-- P1-2 (dictamen del 16/12): el ensayo ya no se da por bueno solo porque la columna siga ahí. La vuelta se ejecuta dentro de un
-- bloque con su propia excepción y se exige que falle CON EL MENSAJE ESPERADO; si la vuelta se ejecuta entera, o falla por otro
-- motivo, el ensayo FALLA. Todo termina en ROLLBACK: no deja nada.
\set ON_ERROR_STOP on
\set vuelta `cat supabase/vueltas/vuelta_20261221110000_recibir_trabajo_en_centro.sql`
begin;
select set_config('ensayo.vuelta', :'vuelta', true);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e4001');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e4001', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '72', 'Centro ficticio 72' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select '9001-72-01', id, 12, 'CANTIDAD', 3, 'ACTIVO', 'CENTRO' from public.centros where numero = '72';
create temp table e (n text primary key, v bigint);
insert into e select 'mto', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e4101', '9001-72-01', 'MTO', 'CANTIDAD', 3, null, '{}', '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
select public.fn_trabajo_recibir('00000000-0000-0000-0000-0000000e4102', (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto')), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
-- 0) P1-2 del dictamen sobre #554: con los equipos EN EL TALLER (aún sin terminar), la vuelta también se niega.
do $$
declare v_err text := null;
begin
  begin execute current_setting('ensayo.vuelta'); exception when others then v_err := sqlerrm; end;
  if v_err is null then raise exception 'ENSAYO FALLA: la vuelta se ejecutó con equipos del centro en el taller'; end if;
  if v_err not like 'No se puede volver atrás:%' then raise exception 'ENSAYO FALLA: la vuelta falló por otro motivo: %', v_err; end if;
  raise notice 'ENSAYO OK (0/2): con equipos del centro en el taller, la vuelta se niega';
end $$;
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e4103', (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado), date '2026-12-16', 2, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
do $$ begin
  if (select count(*) from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado and recibido_en is not null) <> 2 then raise exception 'ENSAYO FALLA: las dos filas tenían que llevar la marca'; end if;
end $$;

-- 1) Con la custodia pendiente, la vuelta TIENE que negarse con su mensaje.
do $$
declare v_err text := null;
begin
  begin
    execute current_setting('ensayo.vuelta');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'ENSAYO FALLA: la vuelta se ejecutó entera con custodia pendiente'; end if;
  if v_err not like 'No se puede volver atrás:%' then raise exception 'ENSAYO FALLA: la vuelta falló por otro motivo: %', v_err; end if;
  if not exists (select 1 from information_schema.columns where table_name = 'trabajo_equipos' and column_name = 'recibido_en') then raise exception 'ENSAYO FALLA: falta la columna'; end if;
  raise notice 'ENSAYO OK (1/2): la vuelta se negó con el mensaje esperado y no dejó nada';
end $$;

-- 2) Se termina la unidad que quedaba, se entrega todo (procedimiento real) y la vuelta se ejecuta DE VERDAD y entera.
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e4105', (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado and situacion = 'EN_TALLER'), date '2026-12-16', null, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000e4104', (select v from e where n = 'mto'), date '2026-12-16', null, '00000000-0000-0000-0000-0000000e4001', 'OFICINA');
do $$ begin execute current_setting('ensayo.vuelta'); end $$;
do $$ begin
  if exists (select 1 from information_schema.columns where table_name = 'trabajo_equipos' and column_name = 'recibido_en') then raise exception 'ENSAYO FALLA: la columna sigue'; end if;
  if (select count(*) from public.respaldo_vuelta_recibido where trabajo_id = (select v from e where n = 'mto')) < 2 then raise exception 'ENSAYO FALLA: no respaldó las marcas'; end if;
  if pg_get_functiondef('public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text)'::regprocedure) like '%recibido_en%' then raise exception 'ENSAYO FALLA: fn_trabajo_entregar no se ha repuesto'; end if;
  if exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_custodia') or to_regproc('public.fn_trabajo_equipos_custodia') is not null then raise exception 'ENSAYO FALLA: queda el disparador de custodia'; end if;
  if (select coalesce(sum(cantidad), 0) from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado) <> 3 or (select coalesce(sum(cantidad), 0) from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and not anulado and situacion = 'ENTREGADO') <> 3 then raise exception 'ENSAYO FALLA: las cantidades no se conservan'; end if;
  raise notice 'ENSAYO OK (2/2): entregadas las 3, la vuelta respalda las marcas, quita columna y disparador y conserva las cantidades';
end $$;
rollback;
