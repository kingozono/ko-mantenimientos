-- Ensayo MANUAL de la vuelta atrás de la 20261223200000 (avisar visitas) con avisos anotados por su función. No lo ejecuta la
-- CI. Solo en una base local desechable con la 20261223200000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261223200000.sql   (desde la raíz del repositorio)
-- Secuencia: aplicada → operar → vuelta → reaplicar → operar → vuelta. Todo en una transacción que termina en ROLLBACK.
-- Solo datos ficticios (cliente 9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1071');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1071', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '98', 'Centro ficticio 98' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-98-01', id, 12 from public.centros where numero = '98';
insert into public.salidas (fecha, estado) values (current_date + 5, 'PREPARADA');
insert into public.paradas (salida_id, plan_id, orden, accion, cita_hora)
  select max(s.id), '9001-98-01', n, 'RECOGIDA', time '11:30' from public.salidas s, generate_series(1, 2) n group by n;
create function pg_temp.p(n int) returns bigint language sql as $$ select id from public.paradas where plan_id = '9001-98-01' and orden = n $$;
create function pg_temp.avisar(clave text, n int, confirma boolean) returns bigint language sql as $$
  select public.fn_visita_avisar(clave::uuid, pg_temp.p(n), 'TELEFONO', 'VISITA', 'TELEFONO FICTICIO', current_date + 5, '11:30', confirma,
                                 '00000000-0000-0000-0000-0000000e1071') $$;
create temp table antes (paso int, paradas jsonb, eventos bigint);
create function pg_temp.foto(n int) returns void language sql as $$
  insert into antes select n, (select jsonb_agg(to_jsonb(p) order by p.id) from public.paradas p), (select count(*) from public.eventos) $$;
create function pg_temp.comprobar(n int, avisos int) returns void language plpgsql as $$
declare a record;
begin
  select * into a from antes where paso = n;
  if (select jsonb_agg(to_jsonb(p) order by p.id) from public.paradas p) is distinct from a.paradas then
    raise exception 'ENSAYO FALLA (%): la vuelta tocó las visitas', n; end if;
  if (select count(*) from public.eventos) <> a.eventos then raise exception 'ENSAYO FALLA (%): la vuelta tocó eventos', n; end if;
  if to_regclass('public.avisos_visita') is not null or to_regclass('public.v_avisos_visita') is not null
     or exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'fn_visita_avisar') then
    raise exception 'ENSAYO FALLA (%): queda algo', n; end if;
  if (select count(*) from public.respaldo_vuelta_200000_avisos_visita) <> avisos then
    raise exception 'ENSAYO FALLA (%): el respaldo no está completo', n; end if;
  if has_table_privilege('authenticated', 'public.respaldo_vuelta_200000_avisos_visita', 'select')
     or has_table_privilege('anon', 'public.respaldo_vuelta_200000_avisos_visita', 'select')
     or not (select relrowsecurity from pg_class where oid = 'public.respaldo_vuelta_200000_avisos_visita'::regclass) then
    raise exception 'ENSAYO FALLA (%): el respaldo se puede leer desde la app', n; end if;
end $$;

-- 1. Operar: una avisada y otra avisada y confirmada en la llamada.
select pg_temp.avisar('00000000-0000-0000-0000-0000000e1701', 1, false);
select pg_temp.avisar('00000000-0000-0000-0000-0000000e1702', 2, true);
select pg_temp.foto(1);
-- 2. Vuelta.
\i supabase/vueltas/vuelta_20261223200000_avisar_visitas.sql
select pg_temp.comprobar(1, 2);
do $$ begin
  if (select confirmacion from public.paradas where id = pg_temp.p(2)) <> 'CONFIRMADA' then
    raise exception 'ENSAYO FALLA: la visita confirmada tenía que seguir confirmada'; end if;
end $$;
-- 3. Reaplicar y operar otra vez.
\i supabase/migrations/20261223200000_avisar_visitas.sql
select pg_temp.avisar('00000000-0000-0000-0000-0000000e1703', 1, false);
select pg_temp.foto(2);
-- 4. Segunda vuelta: conserva lo de la primera.
\i supabase/vueltas/vuelta_20261223200000_avisar_visitas.sql
select pg_temp.comprobar(2, 3);
do $$ begin raise notice 'ENSAYO CORRECTO: dos vueltas sin tocar visitas ni eventos y con todo en el respaldo'; end $$;
rollback;
