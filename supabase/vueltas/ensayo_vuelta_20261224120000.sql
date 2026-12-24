-- Ensayo MANUAL de la vuelta atrás de la 20261224120000 (tipos de servicio). No lo ejecuta la CI. Solo en una base local
-- desechable con la 20261224120000 aplicada, desde la raíz del repositorio:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261224120000.sql
-- Secuencia: aplicada → operar → vuelta que se niega → vuelta → reaplicar → operar → vuelta. Todo en una transacción que termina en
-- ROLLBACK. Solo datos ficticios (cliente 9001), con las funciones reales.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1101');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1101', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '96', 'Centro ficticio 96' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-96-0' || n, c.id, 12 from public.centros c, generate_series(1, 3) n where c.numero = '96';
create function pg_temp.tipo(p_clave text, p_plan text, p_tipo text) returns text language sql as $$
  select public.fn_dato_editar(p_clave::uuid, 'planes', p_plan, jsonb_build_object('modalidad_sat', p_tipo),
    (select jsonb_build_object('modalidad_sat', modalidad_sat) from public.planes where id = p_plan), '00000000-0000-0000-0000-0000000e1101') $$;
create temp table foto (paso int, planes jsonb, eventos bigint);
create function pg_temp.foto(n int) returns void language sql as $$
  insert into foto select n, (select jsonb_agg(to_jsonb(p) order by p.id) from public.planes p), (select count(*) from public.eventos) $$;
create function pg_temp.comprobar(n int, copias int) returns void language plpgsql as $$
declare a record;
begin
  select * into a from foto where paso = n;
  if (select jsonb_agg(to_jsonb(p) order by p.id) from public.planes p) is distinct from a.planes then raise exception 'ENSAYO FALLA (%): la vuelta tocó planes', n; end if;
  if (select count(*) from public.eventos) <> a.eventos then raise exception 'ENSAYO FALLA (%): la vuelta tocó eventos', n; end if;
  if (select count(*) from public.respaldo_vuelta_120000_tipos_servicio) <> copias then raise exception 'ENSAYO FALLA (%): copia incompleta', n; end if;
  if to_regclass('public.tipos_servicio') is not null or exists (select 1 from pg_proc where proname like '%tipo\_servicio%') then
    raise exception 'ENSAYO FALLA (%): queda algo de la migración', n; end if;
  if not exists (select 1 from pg_constraint where conname = 'planes_modalidad_sat_valida') then raise exception 'ENSAYO FALLA (%): no vuelve la lista fija', n; end if;
end $$;

-- 1. Operar: un tipo nuevo puesto en un plan.
select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-0000000e1111', '{"nombre":"Tipo ficticio","donde_se_hace":"CENTRO","movimiento":"NO_SE_MUEVE"}', '00000000-0000-0000-0000-0000000e1101');
select pg_temp.tipo('00000000-0000-0000-0000-0000000e1112', '9001-96-01', 'TIPO_FICTICIO');
select pg_temp.tipo('00000000-0000-0000-0000-0000000e1113', '9001-96-02', 'RUTA_CENTRO');
-- 2. Así la vuelta se niega y no cambia nada.
\set ON_ERROR_STOP off
savepoint s;
\echo (se espera un error: hay un plan con un tipo nuevo)
\i supabase/vueltas/vuelta_20261224120000_tipos_servicio.sql
rollback to savepoint s;
\set ON_ERROR_STOP on
do $$ begin
  if to_regclass('public.tipos_servicio') is null or to_regclass('public.respaldo_vuelta_120000_tipos_servicio') is not null then
    raise exception 'ENSAYO FALLA: la vuelta tenía que negarse'; end if;
  raise notice 'ENSAYO OK (1/3): con un plan de un tipo nuevo, se niega';
end $$;
-- 3. Con ese plan en uno de los cinco, vuelve.
select pg_temp.tipo('00000000-0000-0000-0000-0000000e1114', '9001-96-01', 'RUTA_TALLER');
select pg_temp.foto(1);
\i supabase/vueltas/vuelta_20261224120000_tipos_servicio.sql
select pg_temp.comprobar(1, 6);
-- Como antes: el tipo no manda en «Dónde se hace» y un tipo desconocido se rechaza.
select public.fn_dato_editar('00000000-0000-0000-0000-0000000e1115', 'planes', '9001-96-01', '{"donde_se_hace":"CENTRO"}', '{"donde_se_hace":"TALLER"}', '00000000-0000-0000-0000-0000000e1101');
do $$ begin
  begin
    update public.planes set modalidad_sat = 'TIPO_FICTICIO' where id = '9001-96-03';
    raise exception 'ENSAYO FALLA: admite un tipo desconocido';
  exception when check_violation then null; end;
  raise notice 'ENSAYO OK (2/3): vuelve la lista fija, los planes no cambian y los tipos quedan copiados';
end $$;
-- 4. Reaplicar (con un plan cuyo «Dónde se hace» no cuadra con su tipo: no se toca), operar y volver otra vez.
select pg_temp.foto(2);
\i supabase/migrations/20261224120000_tipos_servicio.sql
do $$ begin
  if (select jsonb_agg(to_jsonb(p) order by p.id) from public.planes p) is distinct from (select planes from foto where paso = 2) then
    raise exception 'ENSAYO FALLA: aplicar la migración tocó planes'; end if;
end $$;
select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-0000000e1121', '{"nombre":"Tipo ficticio","donde_se_hace":"TALLER","movimiento":"AGENCIA"}', '00000000-0000-0000-0000-0000000e1101');
select public.fn_tipo_servicio_guardar('00000000-0000-0000-0000-0000000e1122', '{"codigo":"TALLER","nombre":"Lo trae el cliente"}', '00000000-0000-0000-0000-0000000e1101');
select pg_temp.tipo('00000000-0000-0000-0000-0000000e1123', '9001-96-03', 'RUTA_CENTRO');
select pg_temp.foto(3);
\i supabase/vueltas/vuelta_20261224120000_tipos_servicio.sql
select pg_temp.comprobar(3, 12);
do $$ begin
  if (select count(*) from public.respaldo_vuelta_120000_tipos_servicio where datos ->> 'nombre' = 'Lo trae el cliente') <> 1
     or (select count(*) from public.respaldo_vuelta_120000_tipos_servicio where datos ->> 'nombre' = 'Tipo ficticio') <> 2 then
    raise exception 'ENSAYO FALLA: la segunda vuelta no guardó lo nuevo'; end if;
  raise notice 'ENSAYO OK (3/3): reaplicar no toca planes y la segunda vuelta también guarda lo nuevo';
end $$;
rollback;
