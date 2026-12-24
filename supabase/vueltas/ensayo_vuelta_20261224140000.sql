-- Ensayo MANUAL de la vuelta atrás de la 20261224140000 (tarifa SAT). No lo ejecuta la CI. Solo en una base local desechable con la
-- 20261224140000 aplicada, desde la raíz del repositorio:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261224140000.sql
-- Secuencia: operar → vuelta → operar como antes → preparar y reaplicar → operar → vuelta. Termina en ROLLBACK. Solo datos ficticios (9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1401'), ('00000000-0000-0000-0000-0000000e1402');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000e1401', 'Administración ficticia (ensayo)', 'administracion'), ('00000000-0000-0000-0000-0000000e1402', 'Técnico ficticio (ensayo)', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '98' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace, modalidad_sat, cobertura) select '9001-98-01', id, 12, 'TALLER', 'RUTA_TALLER', 'TOTAL' from public.centros;
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Modelo ficticio 98', 'E98' from public.centros;
insert into public.plan_equipos (plan_id, equipo_id) select '9001-98-01', id from public.equipos;
insert into public.articulos (codigo, descripcion, pvp_centimos, origen) values ('9001-98', 'Pieza ficticia', 100, 'MANUAL');
create function pg_temp.espera(que text, hay text, debe text) returns void language plpgsql as $$ begin
  if hay is distinct from debe then raise exception E'ENSAYO FALLA (%):\n  hay  %\n  debe %', que, hay, debe; end if; end $$;
create function pg_temp.quien(p int) returns void language sql as $$ select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000e140%s","role":"authenticated"}', p), true) $$;
create function pg_temp.operar(k int, precio int) returns void language plpgsql as $$ declare m bigint := (select id from public.modelos_equipos where nombre = 'Modelo ficticio 98'); begin
  perform public.fn_tarifa_guardar(('00000000-0000-0000-0000-0000e14000' || k)::uuid, public.fn_hoy_madrid(), jsonb_build_array(jsonb_build_object('modelo_id', m, 'tipo_servicio', 'RUTA_TALLER', 'cobertura', 'TOTAL', 'precio_centimos', precio)));
  perform public.fn_plan_precios_guardar(('00000000-0000-0000-0000-0000e14100' || k)::uuid, jsonb_build_array(jsonb_build_object('plan_id', '9001-98-01', 'modelo_id', m, 'precio_centimos', precio - 1)));
end $$;
create function pg_temp.tecnico_ve() returns text language plpgsql as $$ declare n text; begin
  perform pg_temp.quien(2); set local role authenticated; select count(*)::text into n from public.articulos; reset role; perform pg_temp.quien(1); return n; end $$;
select pg_temp.quien(1);
select pg_temp.operar(10, 5000);
select pg_temp.espera('propuesta', (select string_agg(pvp_centimos || precio_origen, ',') from public.fn_pedido_propuesta('9001-98-01')), '4999PACTADO');
create temp table w as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000e1420010', '9001-98-01', 'MANTENIMIENTO', 'CANTIDAD', 1) as id;
\i supabase/vueltas/vuelta_20261224140000_tarifa_sat.sql
create function pg_temp.sin_rastro(n int) returns void language plpgsql as $$ begin
  if to_regclass('public.tarifa_precios') is not null or to_regclass('public.plan_precios') is not null or to_regclass('public.tarifa_grupos') is not null
     or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'fn\_tarifa%' or proname in ('fn_plan_precios', 'fn_pedido_propuesta')))
     or has_table_privilege('authenticated', 'public.respaldo_vuelta_24140000', 'select') then raise exception 'ENSAYO FALLA (%): queda algo', n; end if; end $$;
select pg_temp.sin_rastro(1);
select pg_temp.espera('el técnico sigue sin ver el PVP', pg_temp.tecnico_ve(), '0');
-- Operar como antes: el borrador y la propuesta de siempre.
select public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000e1420011', (select id from w), 0, '[{"referencia": "9001-98", "descripcion": "x", "cantidad_centesimas": 100, "pvp_centimos": 100}]');
select pg_temp.espera('borrador', public.fn_pedido_borrador_abrir((select id from w)) -> 'lineas' -> 0 ->> 'pvp_centimos', '100');
select pg_temp.espera('propuesta de siempre', (select count(*) from public.fn_pedido_lineas_propuesta('9001-98-01'))::text, '0');
-- Preparar (el bloque comentado de la vuelta) y reaplicar.
drop policy oficina_lee on public.articulos;
create policy todos_leen on public.articulos for select to authenticated using (true);
do $$ begin
  drop function public.fn_pedido_borrador_abrir(bigint);
  execute replace(pg_get_functiondef('public.fn_pedido_borrador_leer(bigint)'::regprocedure), 'fn_pedido_borrador_leer(', 'fn_pedido_borrador_abrir(');
  execute replace(pg_get_functiondef('public.fn_pedido_borrador_guardar(uuid,bigint,integer,jsonb)'::regprocedure), 'fn_pedido_borrador_leer(', 'fn_pedido_borrador_abrir(');
  drop function public.fn_pedido_borrador_leer(bigint);
  revoke all on function public.fn_pedido_borrador_abrir(bigint) from public, anon;
  grant execute on function public.fn_pedido_borrador_abrir(bigint) to authenticated;
end $$;
\i supabase/migrations/20261224140000_tarifa_sat.sql
select pg_temp.espera('la tarifa no vuelve sola', (select count(*) from public.tarifa_precios)::text, '0');
select pg_temp.espera('el técnico, otra vez cerrado', pg_temp.tecnico_ve(), '0');
select pg_temp.operar(20, 6000);
select pg_temp.espera('borrador tras reaplicar', public.fn_pedido_borrador_abrir((select id from w)) -> 'lineas' -> 0 ->> 'pvp_centimos', '100');
\i supabase/vueltas/vuelta_20261224140000_tarifa_sat.sql
select pg_temp.sin_rastro(2);
select pg_temp.espera('respaldo de las dos vueltas', (select string_agg(que || n, ' ' order by que) from (select que, count(*) n from public.respaldo_vuelta_24140000 where que <> 'tarifa_conceptos' group by 1) z), 'plan_precios2 tarifa_precios2');
do $$ begin raise notice 'ENSAYO CORRECTO: dos vueltas, pedidos intactos y el técnico sin ver precios'; end $$;
rollback;
