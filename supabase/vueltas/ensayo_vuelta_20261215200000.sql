-- Ensayo MANUAL de la vuelta atrás de la 20261215200000 CON DATOS (BD-14). No lo ejecuta la CI. Solo en una base local desechable con la 200000 aplicada
-- y datos ficticios:  psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261215200000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Si algo no se cumple, falla con un mensaje.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e2001');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e2001', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '71', 'Centro ficticio 71' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion) select '9001-71-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '71';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'ENS-1' from public.centros where numero = '71';

create temp table e (n text primary key, v bigint);
-- Un FAB terminado con un equipo que se queda, un INC terminado y un REP abierto desde él (enlace), un MTP con servicio sin plan, un equipo de alquiler.
insert into e select 'fab', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e2101', null, 'FAB', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000e2001', 'OFICINA');
select public.fn_trabajo_terminar('00000000-0000-0000-0000-0000000e2102', (select v from e where n = 'fab'), 'Se queda uno', null, null, null, null, null, '{}',
  '00000000-0000-0000-0000-0000000e2001', 'OFICINA', '[{"modelo":"Generador ficticio","numero_serie":"ENS-FAB-1"}]'::jsonb);
insert into e select 'inc', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e2103', '9001-71-01', 'INC', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000e2001', 'OFICINA');
select public.fn_trabajo_terminar('00000000-0000-0000-0000-0000000e2104', (select v from e where n = 'inc'), 'Pasa a reparación', 'PASA_A_OTRO', null, null, null, null, '{}',
  '00000000-0000-0000-0000-0000000e2001', 'OFICINA');
insert into e select 'rep', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e2105', '9001-71-01', 'REP', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000e2001', 'OFICINA',
  (select id from public.centros where numero = '71'), (select v from e where n = 'inc'));
insert into e select 'mtp', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e2106', null, 'MTP', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000e2001', 'OFICINA',
  (select id from public.centros where numero = '71'));
insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, creado_por)
  values (null, (select v from e where n = 'mtp'), 'MANTENIMIENTO', 'REALIZADO', date '2026-12-15', date '2026-12-15', '00000000-0000-0000-0000-0000000e2001');
update public.equipos set en_alquiler = true where numero_serie = 'ENS-1';

create temp table antes as select
  (select count(*) from public.trabajo_terminados) tt, (select count(*) from public.trabajos where trabajo_origen_id is not null) org,
  (select count(*) from public.servicios where plan_id is null and tipo = 'MANTENIMIENTO') sv, (select count(*) from public.equipos where en_alquiler) alq,
  (select count(*) from public.trabajos) trabajos, (select count(*) from public.servicios) servicios, (select count(*) from public.equipos) equipos;

\i supabase/vueltas/vuelta_20261215200000_terminar_tipos_y_pedidos.sql

do $$
declare a record;
begin
  select * into a from antes;
  if a.tt < 2 or a.org < 1 or a.sv < 1 or a.alq < 1 then raise exception 'El ensayo no preparó los datos: %', a; end if;
  if (select count(*) from public.respaldo_vuelta_200000_trabajo_terminados) <> a.tt then raise exception 'Respaldo de trabajo_terminados incompleto'; end if;
  if (select count(*) from public.respaldo_vuelta_200000_trabajo_origen) <> a.org then raise exception 'Respaldo de enlaces incompleto'; end if;
  if (select count(*) from public.respaldo_vuelta_200000_servicios_sin_plan) <> a.sv then raise exception 'Respaldo de servicios sin plan incompleto'; end if;
  if (select count(*) from public.respaldo_vuelta_200000_equipos_alquiler) <> a.alq then raise exception 'Respaldo de equipos de alquiler incompleto'; end if;
  if to_regclass('public.trabajo_terminados') is not null then raise exception 'trabajo_terminados debería haberse quitado'; end if;
  if exists (select 1 from information_schema.columns where table_name = 'trabajos' and column_name = 'trabajo_origen_id') then raise exception 'trabajo_origen_id debería haberse quitado'; end if;
  if exists (select 1 from information_schema.columns where table_name = 'equipos' and column_name = 'en_alquiler') then raise exception 'en_alquiler debería haberse quitado'; end if;
  if (select count(*) from public.trabajos) <> a.trabajos or (select count(*) from public.servicios) <> a.servicios or (select count(*) from public.equipos) <> a.equipos then
    raise exception 'La vuelta atrás ha borrado trabajos, servicios o equipos';
  end if;
  if exists (select 1 from pg_proc where proname = 'fn_trabajo_terminar' or proname = 'fn_plan_crear_desde_trabajo' or proname = 'fn_trabajo_remoto_cargo') then raise exception 'Quedan funciones nuevas'; end if;
  if has_table_privilege('authenticated', 'public.respaldo_vuelta_200000_trabajo_terminados', 'select') or has_table_privilege('anon', 'public.respaldo_vuelta_200000_servicios_sin_plan', 'select') then
    raise exception 'Las tablas de respaldo no deben ser legibles por anon ni authenticated';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.respaldo_vuelta_200000_trabajo_terminados'::regclass) then raise exception 'Respaldo sin RLS'; end if;
  if not exists (select 1 from pg_constraint where conname = 'servicios_plan_check' and pg_get_constraintdef(oid) like '%trabajo_id IS NOT NULL%') then
    raise exception 'Con servicios sin plan, servicios_plan_check debía quedarse como lo dejó la 200000';
  end if;
  raise notice 'ENSAYO OK: la vuelta copia %, % , % y % filas y no borra datos', a.tt, a.org, a.sv, a.alq;
end $$;
rollback;
