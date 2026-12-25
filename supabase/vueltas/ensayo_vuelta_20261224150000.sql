-- Ensayo MANUAL de la vuelta atrás de la 20261224150000 (check del técnico). No lo ejecuta la CI. Solo en una base local desechable con la
-- 20261224150000 aplicada, desde la raíz del repositorio:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261224150000.sql
-- Secuencia: aplicada → operar → vuelta → operar como antes (y un check que llega tarde) → reaplicar → operar → vuelta.
-- Todo en una transacción que termina en ROLLBACK. Solo datos ficticios (cliente 9001), con las funciones reales.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1501');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1501', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '96' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace) select '9001-96-01', c.id, 12, 'CENTRO' from public.centros c where c.numero = '96';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Modelo ficticio 96', 'S' || n from public.centros, generate_series(1, 5) n where numero = '96';
create function pg_temp.yo() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000e1501'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000e1500' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.modelo() returns bigint language sql as $$ select id from public.modelos_equipos where nombre = 'Modelo ficticio 96' $$;
create function pg_temp.te(n int) returns bigint language sql as $$ select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'S' || n and not te.anulado $$;
create function pg_temp.espera(que text, hay text, debe text) returns void language plpgsql as $$ begin
  if hay is distinct from debe then raise exception E'ENSAYO FALLA (%):\n  hay  %\n  debe %', que, hay, debe; end if; end $$;
create function pg_temp.piezas() returns text language sql as $$ select string_agg(tp.cantidad || tp.causa || tp.cargo, ' ' order by tp.id) from public.trabajo_piezas tp where tp.baja_en is null $$;
create function pg_temp.terminados() returns int language sql as $$ select count(*)::int from public.trabajo_equipos where situacion = 'TERMINADO' and not anulado $$;
-- Un «Terminado» con su check, como lo manda el móvil (plpgsql: la versión del check se mira al llamarla).
create function pg_temp.con_check(n int) returns jsonb language plpgsql as $$ begin
  return jsonb_build_object('trabajo_equipo_id', pg_temp.te(n), 'fecha', current_date, 'check', (select jsonb_build_object('check_id', c.id, 'respuestas',
    jsonb_build_array(jsonb_build_object('linea_id', l.id, 'respuesta', 'SI', 'cantidad', 2, 'causa', 'CAIDA'))) from public.modelo_checks c join public.modelo_check_lineas l on l.check_id = c.id where c.baja_en is null)); end $$;
create function pg_temp.poner_check(k int) returns void language plpgsql as $$ begin
  perform public.fn_modelo_check_guardar(pg_temp.c(k), pg_temp.modelo(), (select jsonb_agg(jsonb_build_object('articulo_id', id)) from public.articulos), pg_temp.yo()); end $$;
create function pg_temp.sin_rastro(n int) returns void language plpgsql as $$ begin
  if to_regclass('public.v_trabajo_checks') is not null or to_regclass('public.modelo_checks') is not null or to_regclass('public.trabajo_check_respuestas') is not null
     or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'fn%check%' or prosrc like '%komto.check_linea%' or prosrc like '%p_check%'))
     or (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'fn_trabajo_equipo_terminar') <> 1 then
    raise exception 'ENSAYO FALLA (%): queda algo del check', n; end if;
  if has_table_privilege('authenticated', 'public.respaldo_vuelta_24150000', 'select')
     or has_function_privilege('anon', 'public.fn_trabajo_equipo_terminar(uuid,bigint,date,integer,uuid,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.fn_trabajo_equipo_terminar(uuid,bigint,date,integer,uuid,text)', 'execute') then
    raise exception 'ENSAYO FALLA (%): permisos', n; end if;
end $$;

-- 1. Operar con la migración.
select public.fn_articulo_guardar(pg_temp.c(1), '{"codigo": "9001-961", "descripcion": "Pieza ficticia"}', pg_temp.yo());
select public.fn_modelo_piezas_guardar(pg_temp.c(2), pg_temp.modelo(), (select jsonb_agg(jsonb_build_object('articulo_id', id)) from public.articulos), pg_temp.yo());
select pg_temp.poner_check(3);
select public.fn_trabajo_abrir(pg_temp.c(4), '9001-96-01', 'MANTENIMIENTO', 'IDENTIFICADOS', null, null, array(select id from public.equipos order by id), pg_temp.yo(), 'OFICINA');
select public.fn_movil_enviar(pg_temp.c(5), 'trabajo_equipo_terminar', pg_temp.con_check(1), now(), pg_temp.yo());
create temp table tarde as select pg_temp.con_check(2) as a;          -- se queda en el móvil, sin enviar
select pg_temp.espera('con check', pg_temp.terminados() || pg_temp.piezas(), '12CAIDAPOR_REVISAR');

-- 2. Vuelta: lo terminado y sus piezas siguen igual.
\i supabase/vueltas/vuelta_20261224150000_check_equipo.sql
select pg_temp.sin_rastro(1);
select pg_temp.espera('tras la vuelta', pg_temp.terminados() || pg_temp.piezas(), '12CAIDAPOR_REVISAR');
select pg_temp.espera('respaldo', (select string_agg(que || n, ' ' order by que) from (select que, count(*) n from public.respaldo_vuelta_24150000 group by 1) z),
  'modelo_check_lineas1 modelo_checks1 trabajo_check_respuestas1 trabajo_checks1');

-- 3. Operar como antes, y el check que llega tarde se rechaza con lo que hay que hacer (no se pierden sus piezas en silencio).
select public.fn_movil_enviar(pg_temp.c(6), 'trabajo_equipo_terminar', (select a - 'check' from tarde) || jsonb_build_object('trabajo_equipo_id', pg_temp.te(3)), now(), pg_temp.yo());
do $$ declare v text; begin
  begin perform public.fn_movil_enviar(pg_temp.c(7), 'trabajo_equipo_terminar', (select a from tarde), now(), pg_temp.yo()); v := 'ha entrado';
  exception when others then v := sqlerrm; end;
  perform pg_temp.espera('check tarde', left(v, 45), 'El check del equipo no está disponible ahora:');
end $$;
select pg_temp.espera('operar como antes', pg_temp.terminados()::text, '2');

-- 4. Reaplicar y operar.
\i supabase/migrations/20261224150000_check_equipo.sql
select pg_temp.espera('sin el aviso de la vuelta', (position('no está disponible ahora' in pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure)))::text, '0');
select pg_temp.poner_check(8);
select public.fn_movil_enviar(pg_temp.c(9), 'trabajo_equipo_terminar', pg_temp.con_check(4), now(), pg_temp.yo());
select public.fn_movil_enviar(pg_temp.c(10), 'trabajo_equipo_terminar', jsonb_build_object('trabajo_equipo_id', pg_temp.te(5), 'fecha', current_date), now(), pg_temp.yo());
select pg_temp.espera('checks', (select string_agg(coalesce(sin_check, 'v' || version), ' ' order by numero_serie) from public.v_trabajo_checks), 'ANTERIOR ANTERIOR v1 APP_ANTERIOR');

-- 5. Segunda vuelta: el respaldo conserva lo de la primera y añade lo nuevo.
\i supabase/vueltas/vuelta_20261224150000_check_equipo.sql
select pg_temp.sin_rastro(2);
select pg_temp.espera('respaldo de las dos vueltas', (select count(*) filter (where que = 'modelo_checks') || '|' || count(*) filter (where que = 'trabajo_checks') from public.respaldo_vuelta_24150000), '2|3');
select pg_temp.espera('al final', pg_temp.terminados() || pg_temp.piezas(), '42CAIDAPOR_REVISAR 2CAIDAPOR_REVISAR');
do $$ begin raise notice 'ENSAYO CORRECTO: dos vueltas, nada perdido y el check que llega tarde avisa'; end $$;
rollback;
