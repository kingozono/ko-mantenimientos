-- Ensayo MANUAL de la vuelta atrás de la 20261223190000 (borrador de fechas de los planes) con borradores hechos por sus
-- funciones. No lo ejecuta la CI. Solo en una base local desechable con la 20261223190000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261223190000.sql   (desde la raíz del repositorio)
-- Secuencia: aplicada → operar → vuelta → reaplicar → operar → vuelta. Todo en una transacción que termina en ROLLBACK.
-- Solo datos ficticios (cliente 9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1061');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000e1061', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '97', 'Centro ficticio 97' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, fecha_programada)
  select '9001-97-0' || n, c.id, 12, current_date + 30 from public.centros c, generate_series(1, 3) n where c.numero = '97';

-- Un borrador con dos planes: uno se autoriza (si p_autorizar) y el otro se queda sin marcar.
create function pg_temp.operar(p text, dias int, p_autorizar boolean) returns bigint language plpgsql as $$
declare v bigint; a uuid := '00000000-0000-0000-0000-0000000e1061'; f1 date; f2 date;
begin
  select fecha_programada into f1 from public.planes where id = '9001-97-01';
  select fecha_programada into f2 from public.planes where id = '9001-97-02';
  v := public.fn_planes_borrador_crear((p || '01')::uuid, 'Ensayo de borrador', a);
  perform public.fn_planes_borrador_anadir((p || '02')::uuid, v, jsonb_build_array(
    jsonb_build_object('plan_id', '9001-97-01', 'antes', f1, 'fecha', current_date + dias),
    jsonb_build_object('plan_id', '9001-97-02', 'antes', f2, 'fecha', current_date + dias)), a);
  perform public.fn_planes_borrador_filas_cambiar((p || '03')::uuid, v, array['9001-97-02'], '{"marcada": false}', a);
  if p_autorizar then
    perform public.fn_planes_borrador_autorizar((p || '04')::uuid, v, jsonb_build_array(
      jsonb_build_object('plan_id', '9001-97-01', 'antes', f1, 'fecha', current_date + dias)), a);
  end if;
  return v;
end $$;
create temp table antes (paso int, planes jsonb, eventos bigint);
create function pg_temp.foto(n int) returns void language sql as $$
  insert into antes select n, (select jsonb_agg(to_jsonb(p) order by p.id) from public.planes p), (select count(*) from public.eventos) $$;
create function pg_temp.comprobar(n int, borradores int, filas int) returns void language plpgsql as $$
declare a record;
begin
  select * into a from antes where paso = n;
  if (select jsonb_agg(to_jsonb(p) order by p.id) from public.planes p) is distinct from a.planes then
    raise exception 'ENSAYO FALLA (%): la vuelta tocó planes', n; end if;
  if (select count(*) from public.eventos) <> a.eventos then raise exception 'ENSAYO FALLA (%): la vuelta tocó eventos', n; end if;
  if to_regclass('public.planes_borradores') is not null or to_regclass('public.planes_borradores_filas') is not null
     or to_regclass('public.v_planes_borradores') is not null or to_regclass('public.v_planes_borradores_filas') is not null
     or exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname like 'fn\_planes\_borrador%') then
    raise exception 'ENSAYO FALLA (%): queda algo del borrador', n; end if;
  if (select count(*) from public.respaldo_vuelta_190000_borradores) <> borradores
     or (select count(*) from public.respaldo_vuelta_190000_filas) <> filas then
    raise exception 'ENSAYO FALLA (%): el respaldo no está completo', n; end if;
  if has_table_privilege('authenticated', 'public.respaldo_vuelta_190000_filas', 'select')
     or not (select relrowsecurity from pg_class where oid = 'public.respaldo_vuelta_190000_filas'::regclass) then
    raise exception 'ENSAYO FALLA (%): el respaldo se puede leer desde la app', n; end if;
end $$;

-- 1. Operar: un borrador autorizado y otro abierto.
select pg_temp.operar('00000000-0000-0000-0000-0000000e11', 60, true);
select pg_temp.operar('00000000-0000-0000-0000-0000000e12', 90, false);
select pg_temp.foto(1);
-- 2. Vuelta.
\i supabase/vueltas/vuelta_20261223190000_planes_borradores.sql
select pg_temp.comprobar(1, 2, 4);
do $$ begin
  if (select fecha_programada from public.planes where id = '9001-97-01') <> current_date + 60 then
    raise exception 'ENSAYO FALLA: lo autorizado tenía que quedarse en su fecha nueva'; end if;
end $$;
-- 3. Reaplicar y operar otra vez.
\i supabase/migrations/20261223190000_planes_borradores.sql
select pg_temp.operar('00000000-0000-0000-0000-0000000e13', 120, true);
select pg_temp.foto(2);
-- 4. Segunda vuelta: conserva lo de la primera.
\i supabase/vueltas/vuelta_20261223190000_planes_borradores.sql
select pg_temp.comprobar(2, 3, 6);
do $$ begin raise notice 'ENSAYO CORRECTO: dos vueltas sin tocar planes ni eventos y con todo en el respaldo'; end $$;
rollback;
