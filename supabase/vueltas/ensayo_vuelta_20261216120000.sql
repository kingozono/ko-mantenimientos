-- Ensayo MANUAL de la vuelta atrás de la 20261216120000 (cobertura del sustituto) CON SUSTITUCIONES REALES: una permanente (SE_QUEDA), una temporal y un intercambio.
-- No lo ejecuta la CI. Solo en una base local desechable con la 120000 aplicada (y, antes, la 020000 de #510, de la que depende):
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261216120000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e5001');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e5001', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '73', 'Centro ficticio 73' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion) select '9001-73-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '73';
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'ENS-73-' || n from public.centros c, generate_series(1, 4) n where c.numero = '73';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select '9001-73-01', e.id, date '2026-11-01' from public.equipos e where e.numero_serie like 'ENS-73-%';
create temp table e (n text primary key, v bigint);
create function pg_temp.eq(s text) returns bigint language sql as $$ select id from public.equipos where numero_serie = s $$;
insert into e select 'rep1', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e5101', '9001-73-01', 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('ENS-73-1')], '00000000-0000-0000-0000-0000000e5001', 'OFICINA');
insert into e select 'rep2', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e5102', '9001-73-01', 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('ENS-73-2')], '00000000-0000-0000-0000-0000000e5001', 'OFICINA');
insert into e select 'mto', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e5103', '9001-73-01', 'MTO', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('ENS-73-3')], '00000000-0000-0000-0000-0000000e5001', 'OFICINA');
-- Operaciones reales: permanente, temporal e intercambio
select public.fn_trabajo_equipo_sustituir('00000000-0000-0000-0000-0000000e5201', (select v from e where n = 'rep1'), (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'rep1') and equipo_id = pg_temp.eq('ENS-73-1')), pg_temp.eq('ENS-73-1'), 'Generador ficticio', 'ENS-DEJADO-P', 'SE_QUEDA', '00000000-0000-0000-0000-0000000e5001', 'OFICINA', null);
select public.fn_trabajo_equipo_sustituir('00000000-0000-0000-0000-0000000e5202', (select v from e where n = 'rep2'), (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'rep2') and equipo_id = pg_temp.eq('ENS-73-2')), pg_temp.eq('ENS-73-2'), 'Generador ficticio', 'ENS-DEJADO-T', 'TEMPORAL', '00000000-0000-0000-0000-0000000e5001', 'OFICINA', null);
select public.fn_trabajo_equipo_intercambiar('00000000-0000-0000-0000-0000000e5203', (select v from e where n = 'mto'), (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'mto') and equipo_id = pg_temp.eq('ENS-73-3')), pg_temp.eq('ENS-73-3'), 'Generador ficticio', 'ENS-DEJADO-I', date '2026-12-16', 'SE_QUEDA', '00000000-0000-0000-0000-0000000e5001', 'OFICINA', null);
create temp table antes as select
  (select count(*) from public.plan_equipos where baja_en is null and plan_id = '9001-73-01') as vinculos,
  (select count(*) from public.equipos where en_alquiler and numero_serie = 'ENS-DEJADO-T') as alquiler,
  (select count(*) from public.eventos where tipo like 'trabajo_equipo_%' and clave_operacion::text like '00000000-0000-0000-0000-0000000e52%') as eventos;
\i supabase/vueltas/vuelta_20261216120000_sustituto_cobertura.sql
do $$
declare a record;
begin
  select * into a from antes;
  if (select count(*) from public.plan_equipos where baja_en is null and plan_id = '9001-73-01') <> a.vinculos then raise exception 'ENSAYO FALLA: la vuelta cambió los vínculos de plan'; end if;
  if (select count(*) from public.equipos where en_alquiler and numero_serie = 'ENS-DEJADO-T') <> a.alquiler or a.alquiler <> 1 then raise exception 'ENSAYO FALLA: la marca de préstamo no se conservó'; end if;
  if (select count(*) from public.eventos where tipo like 'trabajo_equipo_%' and clave_operacion::text like '00000000-0000-0000-0000-0000000e52%') <> a.eventos then raise exception 'ENSAYO FALLA: la vuelta tocó eventos'; end if;
  if exists (select 1 from pg_proc where proname = 'fn_trabajo_equipo_sustituir' and pg_get_function_arguments(oid) ~ 'p_cobertura') then raise exception 'ENSAYO FALLA: queda p_cobertura'; end if;
  raise notice 'ENSAYO OK (1/2): tras la vuelta los datos de las tres operaciones (vínculos, préstamo, eventos) siguen igual y la firma antigua está repuesta';
end $$;
-- Con la firma antigua (sin cobertura) funciona la operación de siempre, también la reparación sin plan que trae la 020000
insert into e select 'rep3', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e5104', null, 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('ENS-73-4')], '00000000-0000-0000-0000-0000000e5001', 'OFICINA', (select id from public.centros where numero = '73'));
select public.fn_trabajo_equipo_sustituir('00000000-0000-0000-0000-0000000e5204', (select v from e where n = 'rep3'), (select id from public.trabajo_equipos where trabajo_id = (select v from e where n = 'rep3') and equipo_id = pg_temp.eq('ENS-73-4')), pg_temp.eq('ENS-73-4'), 'Generador ficticio', 'ENS-DEJADO-V', '00000000-0000-0000-0000-0000000e5001', 'OFICINA', null);
do $$ begin
  if not exists (select 1 from public.equipos where numero_serie = 'ENS-DEJADO-V' and activo) then raise exception 'ENSAYO FALLA: la función repuesta no sustituye (reparación sin plan)'; end if;
  raise notice 'ENSAYO OK (2/2): la función repuesta sustituye en una reparación sin plan (la 020000 sigue aplicada debajo)';
end $$;
rollback;
