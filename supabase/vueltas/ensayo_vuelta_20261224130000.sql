-- Ensayo MANUAL de la vuelta atrás de la 20261224130000 (coberturas). No lo ejecuta la CI. Solo en una base local desechable con la
-- 20261224130000 aplicada y SIN las posteriores, desde la raíz del repositorio. Si están, antes van sus vueltas, en este orden:
-- 20261224150000 (check), 20261224140000 (tarifa) y, la última, 20261224130000 (esta).
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261224130000.sql
-- Secuencia: aplicada → operar → se niega (cobertura nueva) → se niega (transporte sin revisar) → vuelta → operar como antes →
-- reaplicar → operar → vuelta. Todo en una transacción que termina en ROLLBACK. Solo datos ficticios (cliente 9001), con las funciones reales.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1301');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1301', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '97' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-97-0' || n, c.id, 12 from public.centros c, generate_series(1, 3) n where c.numero = '97';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Modelo ficticio 97', 'S' || n from public.centros, generate_series(1, 3) n where numero = '97';
create function pg_temp.yo() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000e1301'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000e1300' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.art(p text) returns bigint language sql as $$ select id from public.articulos where codigo = p $$;
create function pg_temp.modelo() returns bigint language sql as $$ select id from public.modelos_equipos where nombre = 'Modelo ficticio 97' $$;
create function pg_temp.te(n int) returns bigint language sql as $$ select te.id from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id where t.plan_id = '9001-97-0' || n and t.estado = 'ABIERTO' and not te.anulado $$;
create function pg_temp.espera(que text, hay text, debe text) returns void language plpgsql as $$ begin
  if hay is distinct from debe then raise exception E'ENSAYO FALLA (%):\n  hay  %\n  debe %', que, hay, debe; end if; end $$;
create function pg_temp.piezas() returns text language sql as $$
  select string_agg(a.codigo || ':' || tp.cargo || ':' || coalesce(tp.cubierta::text, '?') || ':' || coalesce(tp.revision, '-'), ' ' order by tp.id) from public.trabajo_piezas tp join public.articulos a on a.id = tp.articulo_id $$;
create function pg_temp.marcas() returns text language sql as $$
  select string_agg(a.codigo || ':' || mp.cubre_total::int || mp.cubre_select::int, ' ' order by a.codigo) || case when max(m.cobertura_definida_en) is null then ' sin revisar' else ' revisado' end
  from public.modelo_piezas mp join public.articulos a on a.id = mp.articulo_id join public.modelos_equipos m on m.id = mp.modelo_id where mp.baja_en is null and m.id = pg_temp.modelo() $$;
create function pg_temp.abrir(k int, n int) returns void language sql as $$
  select public.fn_trabajo_abrir(pg_temp.c(k), '9001-97-0' || n, 'MANTENIMIENTO', 'IDENTIFICADOS', null, null, array[(select id from public.equipos where numero_serie = 'S' || n)], pg_temp.yo(), 'OFICINA') $$;
create function pg_temp.sin_rastro(n int) returns void language plpgsql as $$ begin
  if to_regclass('public.v_coberturas') is not null or to_regclass('public.coberturas_familias') is not null or to_regclass('public.modelo_piezas_excepciones') is not null
     or to_regclass('public.v_viajes_trabajo') is not null or to_regclass('public.trabajo_viajes_revisiones') is not null
     or exists (select 1 from pg_attribute where attname in ('causa', 'viajes_incluidos', 'viajes_desde', 'cobertura_huella', 'cubre_mal_uso') and not attisdropped and attrelid in ('public.trabajo_piezas'::regclass, 'public.trabajos'::regclass, 'public.modelos_equipos'::regclass, 'public.coberturas'::regclass))
     or position('trabajo_pieza' in pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure) || pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure)) > 0
     or position('trabajo_equipo_diagnosticar' in pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure)) = 0 then
    raise exception 'ENSAYO FALLA (%): queda algo, o se ha quitado de más', n; end if;
  if has_table_privilege('authenticated', 'public.respaldo_vuelta_24130000', 'select') or has_function_privilege('anon', 'public.fn_trabajo_pieza_marcar(uuid,bigint,bigint,integer,uuid,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.fn_trabajo_pieza_marcar(uuid,bigint,bigint,integer,uuid,text)', 'execute') then
    raise exception 'ENSAYO FALLA (%): permisos', n; end if;
end $$;

-- 1. Operar con la migración.
select public.fn_familia_articulos_guardar(pg_temp.c(1), '{"nombre": "Filtros ficticios"}', pg_temp.yo());
select public.fn_articulo_guardar(pg_temp.c(n + 1), jsonb_build_object('codigo', '9001-97' || n, 'descripcion', 'Pieza ficticia', 'familia_id', case when n = 1 then (select id from public.familias_articulos) end), pg_temp.yo()) from generate_series(1, 3) n;
select public.fn_cobertura_guardar(pg_temp.c(5), jsonb_build_object('codigo', 'SELECT', 'familias', (select jsonb_agg(jsonb_build_object('familia_id', id)) from public.familias_articulos)), pg_temp.yo());
select public.fn_modelo_piezas_guardar(pg_temp.c(6), pg_temp.modelo(), (select jsonb_agg(jsonb_build_object('articulo_id', id) || case when codigo = '9001-973' then '{"excepciones": {"TOTAL": false}}'::jsonb else '{}'::jsonb end order by codigo) from public.articulos), pg_temp.yo());
select public.fn_modelo_cobertura_definida(pg_temp.c(7), pg_temp.modelo(), true, pg_temp.yo());
select public.fn_plan_cobertura(pg_temp.c(8), '9001-97-01', 'TOTAL', pg_temp.yo()), public.fn_plan_cobertura(pg_temp.c(9), '9001-97-02', 'SELECT', pg_temp.yo());
select pg_temp.abrir(10, 1), pg_temp.abrir(11, 2);
select public.fn_trabajo_pieza_marcar(pg_temp.c(12), pg_temp.te(1), pg_temp.art('9001-971'), 1, pg_temp.yo(), 'OFICINA', 'TRANSPORTE', 'AGENCIA');
select public.fn_trabajo_pieza_marcar(pg_temp.c(13), pg_temp.te(1), pg_temp.art('9001-972'), 1, pg_temp.yo(), 'OFICINA', 'CAIDA');
select public.fn_trabajo_pieza_marcar(pg_temp.c(23), pg_temp.te(2), pg_temp.art('9001-971'), 1, pg_temp.yo(), 'OFICINA', 'MAL_USO');
select public.fn_cobertura_guardar(pg_temp.c(14), '{"nombre": "Otra ficticia", "viajes_ida": 1, "viajes_vuelta": 1, "alcance": "TODAS"}', pg_temp.yo());
select public.fn_modelo_cobertura_definida(pg_temp.c(15), pg_temp.modelo(), true, pg_temp.yo());
select public.fn_plan_cobertura(pg_temp.c(16), '9001-97-03', 'OTRAFICTICIA', pg_temp.yo());
create temp table n as select count(*) as eventos from public.eventos;

-- 2. Se niega dos veces, sin cambiar nada.
\set ON_ERROR_STOP off
savepoint a;
\i supabase/vueltas/vuelta_20261224130000_coberturas.sql
rollback to a;
\set ON_ERROR_STOP on
select pg_temp.espera('tras negarse', (select cobertura from public.planes where id = '9001-97-03') || (to_regclass('public.v_coberturas') is not null)::text, 'OTRAFICTICIAtrue');
select public.fn_plan_cobertura(pg_temp.c(17), '9001-97-03', null, pg_temp.yo());
\set ON_ERROR_STOP off
savepoint b;
\i supabase/vueltas/vuelta_20261224130000_coberturas.sql
rollback to b;
\set ON_ERROR_STOP on
select pg_temp.espera('tras negarse otra vez', (to_regclass('public.v_coberturas') is not null)::text, 'true');
select public.fn_trabajo_pieza_revisar(pg_temp.c(18), (select id from public.trabajo_piezas where causa = 'TRANSPORTE'), 'NO_SE_COBRA', 'La agencia (ficticio)', pg_temp.yo());

-- 3. Vuelta: los modelos y las piezas se siguen entendiendo igual.
select pg_temp.espera('marcas', pg_temp.marcas(), '9001-971:11 9001-972:10 9001-973:00 revisado');
\i supabase/vueltas/vuelta_20261224130000_coberturas.sql
select pg_temp.sin_rastro(1);
select pg_temp.espera('marcas tras la vuelta', pg_temp.marcas(), '9001-971:11 9001-972:10 9001-973:00 revisado');
select pg_temp.espera('piezas tras la vuelta', pg_temp.piezas(), '9001-971:POR_REVISAR:false:NO_SE_COBRA 9001-972:SIN_CARGO:true:- 9001-971:POR_REVISAR:false:-');
select pg_temp.espera('coberturas', (select string_agg(codigo || nombre || orden, ' ' order by orden) from public.coberturas), 'TOTALCobertura TOTAL1 SELECTCobertura SELECT2');
select pg_temp.espera('respaldo', (select string_agg(que || n, ' ' order by que) from (select que, count(*) n from public.respaldo_vuelta_24130000 group by 1) z),
  'coberturas3 coberturas_familias1 modelo_piezas_excepciones1 trabajo_piezas3 trabajos2');

-- 4. Operar como antes. La marcada como mal uso se quita y se anota otra vez: sin causa, como siempre.
select public.fn_trabajo_pieza_quitar(pg_temp.c(24), (select max(id) from public.trabajo_piezas), pg_temp.yo());
select public.fn_trabajo_pieza_marcar(pg_temp.c(20), pg_temp.te(2), pg_temp.art('9001-972'), 1, pg_temp.yo(), 'OFICINA');
select public.fn_trabajo_pieza_marcar(pg_temp.c(21), pg_temp.te(2), pg_temp.art('9001-971'), 1, pg_temp.yo(), 'OFICINA');
select pg_temp.espera('la regla de antes', pg_temp.piezas(), '9001-971:POR_REVISAR:false:NO_SE_COBRA 9001-972:SIN_CARGO:true:- 9001-971:POR_REVISAR:false:- 9001-972:POR_REVISAR:false:- 9001-971:SIN_CARGO:true:-');

-- 5. Reaplicar: las marcas de los modelos se conservan (a mano donde no coinciden con la regla) y el modelo sigue revisado.
\i supabase/migrations/20261224130000_coberturas.sql
select pg_temp.espera('marcas al reaplicar', pg_temp.marcas() || (select count(*) from public.modelo_piezas_excepciones where baja_en is null), '9001-971:11 9001-972:10 9001-973:00 revisado2');
select pg_temp.espera('la revisión vale', public.fn_modelo_cobertura_vigente(pg_temp.modelo())::text, 'true');
select public.fn_trabajo_pieza_marcar(pg_temp.c(20), pg_temp.te(2), pg_temp.art('9001-972'), 1, pg_temp.yo(), 'OFICINA');   -- reintento de lo anotado con la forma anterior
select public.fn_trabajo_pieza_marcar(pg_temp.c(22), pg_temp.te(1), pg_temp.art('9001-973'), 1, pg_temp.yo(), 'OFICINA', 'CAIDA');
select pg_temp.espera('operar otra vez', (select cargo || causa from public.trabajo_piezas order by id desc limit 1), 'POR_REVISARCAIDA');

-- 6. Segunda vuelta: el respaldo conserva lo de la primera y añade lo nuevo.
\i supabase/vueltas/vuelta_20261224130000_coberturas.sql
select pg_temp.sin_rastro(2);
select pg_temp.espera('respaldo de las dos vueltas', (select count(*) filter (where que = 'coberturas') || '|' || count(*) filter (where que = 'trabajo_piezas') || '|' || count(*) filter (where que = 'modelo_piezas_excepciones') from public.respaldo_vuelta_24130000), '5|4|3');
select pg_temp.espera('marcas al final', pg_temp.marcas(), '9001-971:11 9001-972:10 9001-973:00 revisado');
do $$ begin raise notice 'ENSAYO CORRECTO: se niega cuando debe, dos vueltas, nada mal entendido'; end $$;
rollback;
