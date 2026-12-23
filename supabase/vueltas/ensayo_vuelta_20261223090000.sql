-- Ensayo MANUAL de la vuelta atrás de la 20261223090000 (anular un trabajo) con anulaciones hechas por la función.
-- No lo ejecuta la CI. Solo en una base local desechable con la 20261223090000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261223090000.sql   (desde la raíz del repositorio)
-- Secuencia: aplicada → anular → vuelta → reaplicar → anular otro → vuelta. Todo en una transacción que termina en
-- ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1051'), ('00000000-0000-0000-0000-0000000e1052');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000e1051', 'Oficina ficticia (ensayo)', 'oficina', true),
  ('00000000-0000-0000-0000-0000000e1052', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '96', 'Centro ficticio 96' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
  select '9001-96-0' || n, c.id, 12, 'CANTIDAD', 2, 'ACTIVO', 'CENTRO' from public.centros c, generate_series(1, 2) n where c.numero = '96';
create temp table t (n text primary key, v bigint);
insert into t values
  ('a', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e1101', '9001-96-01', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}',
                                '00000000-0000-0000-0000-0000000e1051')),
  ('b', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e1102', '9001-96-02', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}',
                                '00000000-0000-0000-0000-0000000e1051'));
-- a: PARCIAL vigente y una visita en una salida confirmada de mañana (una de hoy contaría ya como empezada).
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e1103',
  (select id from public.trabajo_equipos where trabajo_id = (select v from t where n = 'a')), current_date, 1, '00000000-0000-0000-0000-0000000e1051');
select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000e1104', (select v from t where n = 'a'), current_date, false,
  null, null, '00000000-0000-0000-0000-0000000e1051');
insert into public.salidas (fecha, estado) values ((now() at time zone 'Europe/Madrid')::date + 1, 'CONFIRMADA');
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion)
  select max(s.id), '9001-96-01', (select v from t where n = 'a'), 1, 'MANTENIMIENTO_CENTRO' from public.salidas s;
-- Pedido generado con los dos trabajos.
select fichero_id from public.fn_pedidos_generar('00000000-0000-0000-0000-0000000e1105',
  array[(select v from t where n = 'a'), (select v from t where n = 'b')], date '2026-12-01');

-- 1. Operar con la migración aplicada.
select public.fn_trabajo_anular('00000000-0000-0000-0000-0000000e1110', (select v from t where n = 'a'), 'Ensayo de anulación',
  '00000000-0000-0000-0000-0000000e1052');
create temp table antes as select
  (select estado from public.trabajos where id = (select v from t where n = 'a')) as estado_a,
  (select anulado_en from public.trabajos where id = (select v from t where n = 'a')) as anulado_en_a,
  (select count(*) from public.paradas where cancelada_en is not null) as canceladas,
  (select count(*) from public.servicios where anulado) as serv_anulados,
  (select count(*) from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-0000000e11%'
                                           or tipo in ('trabajo_anular', 'parada_cancelar')) as eventos;

-- 2. Vuelta.
\i supabase/vueltas/vuelta_20261223090000_trabajo_anular.sql
do $$
declare a record;
begin
  select * into a from antes;
  if a.estado_a <> 'ANULADO' or a.anulado_en_a is null or a.canceladas <> 1 or a.serv_anulados <> 1 then
    raise exception 'ENSAYO FALLA: el escenario no es el esperado (%)', row_to_json(a); end if;
  if to_regprocedure('public.fn_trabajo_anular(uuid, bigint, text, uuid, text)') is not null then
    raise exception 'ENSAYO FALLA: la función sigue existiendo'; end if;
  if md5(pg_get_viewdef('public.v_pedidos_afectados'::regclass)) <> '9d7cc9b9b90c360cf6ef9e8f12ef32fc' then
    raise exception 'ENSAYO FALLA: v_pedidos_afectados no vuelve a su definición de main'; end if;
  if (select estado from public.trabajos where id = (select v from t where n = 'a')) <> a.estado_a
     or (select anulado_en from public.trabajos where id = (select v from t where n = 'a')) is distinct from a.anulado_en_a
     or (select count(*) from public.paradas where cancelada_en is not null) <> a.canceladas
     or (select count(*) from public.servicios where anulado) <> a.serv_anulados then
    raise exception 'ENSAYO FALLA: la vuelta tocó datos'; end if;
  if (select count(*) from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-0000000e11%'
                                           or tipo in ('trabajo_anular', 'parada_cancelar')) <> a.eventos then
    raise exception 'ENSAYO FALLA: la vuelta tocó eventos'; end if;
  -- El aviso del pedido sigue saliendo, ya sin autor ni motivo (como antes de la migración).
  if (select count(*) from public.v_pedidos_afectados where cambio = 'TRABAJO ANULADO' and motivo is null) <> 1 then
    raise exception 'ENSAYO FALLA: el aviso del pedido no queda como en main'; end if;
end $$;

-- 3. Reaplicar y operar otra vez.
\i supabase/migrations/20261223090000_trabajo_anular.sql
do $$
begin
  if (select motivo from public.v_pedidos_afectados where cambio = 'TRABAJO ANULADO') is distinct from 'Ensayo de anulación' then
    raise exception 'ENSAYO FALLA: al reaplicar, el aviso no recupera el motivo del evento'; end if;
  if public.fn_trabajo_anular('00000000-0000-0000-0000-0000000e1110', (select v from t where n = 'a'), 'Ensayo de anulación',
       '00000000-0000-0000-0000-0000000e1052') <> (select v from t where n = 'a') then
    raise exception 'ENSAYO FALLA: el reintento tras reaplicar no devuelve lo mismo'; end if;
end $$;
select public.fn_trabajo_anular('00000000-0000-0000-0000-0000000e1120', (select v from t where n = 'b'), 'Segundo ensayo',
  '00000000-0000-0000-0000-0000000e1052');

-- 4. Segunda vuelta.
\i supabase/vueltas/vuelta_20261223090000_trabajo_anular.sql
do $$
begin
  if to_regprocedure('public.fn_trabajo_anular(uuid, bigint, text, uuid, text)') is not null
     or md5(pg_get_viewdef('public.v_pedidos_afectados'::regclass)) <> '9d7cc9b9b90c360cf6ef9e8f12ef32fc' then
    raise exception 'ENSAYO FALLA: la segunda vuelta no deja el esquema de main'; end if;
  if (select string_agg(estado, ',' order by id) from public.trabajos where plan_id like '9001-96-%') <> 'ANULADO,ANULADO' then
    raise exception 'ENSAYO FALLA: la segunda vuelta tocó los trabajos anulados'; end if;
  if (select count(*) from public.eventos where tipo = 'trabajo_anular') <> 2 then
    raise exception 'ENSAYO FALLA: la segunda vuelta tocó eventos'; end if;
  if (select count(*) from public.v_pedidos_afectados where cambio = 'TRABAJO ANULADO') <> 2 then
    raise exception 'ENSAYO FALLA: el pedido no avisa de los dos trabajos anulados'; end if;
  raise notice 'ENSAYO CORRECTO: vuelta y reaplicación sin tocar datos ni eventos';
end $$;
rollback;
