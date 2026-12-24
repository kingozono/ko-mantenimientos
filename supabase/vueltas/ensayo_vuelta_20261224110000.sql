-- Ensayo MANUAL de la vuelta atrás de la 20261224110000 (familias y grupos/modelos de artículos) con datos hechos por sus funciones. No lo ejecuta
-- la CI. Solo en una base local desechable, SIN artículos y con la 20261224110000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261224110000.sql   (desde la raíz del repositorio)
-- Secuencia: aplicada → operar → vuelta → operar como antes (textos libres) → reaplicar (convierte) → operar → vuelta.
-- Todo en una transacción que termina en ROLLBACK. Solo datos ficticios.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1101');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1101', 'Oficina ficticia (ensayo)', 'oficina', true);
create function pg_temp.art(clave int, datos jsonb) returns bigint language plpgsql as $$ begin
  return public.fn_articulo_guardar(('00000000-0000-0000-0000-0000e11010' || clave)::uuid, datos, '00000000-0000-0000-0000-0000000e1101'); end $$;
create function pg_temp.fam(clave int, datos jsonb) returns bigint language plpgsql as $$ begin
  return public.fn_familia_articulos_guardar(('00000000-0000-0000-0000-0000e11020' || clave)::uuid, datos, '00000000-0000-0000-0000-0000000e1101'); end $$;
create function pg_temp.gru(clave int, datos jsonb) returns bigint language plpgsql as $$ begin
  return public.fn_grupo_articulos_guardar(('00000000-0000-0000-0000-0000e11030' || clave)::uuid, datos, '00000000-0000-0000-0000-0000000e1101'); end $$;
create function pg_temp.textos() returns text language sql as $$
  select string_agg(codigo || '=' || coalesce(familia_codigo, '-') || '/' || coalesce(familia_nombre, '-'), ' · ' order by codigo) from public.articulos $$;
create function pg_temp.espera(que text, hay text, debe text) returns void language plpgsql as $$ begin
  if hay is distinct from debe then raise exception E'ENSAYO FALLA (%):\n  hay  %\n  debe %', que, hay, debe; end if; end $$;
create function pg_temp.sin_rastro(vuelta int) returns void language plpgsql as $$ begin
  if coalesce(to_regclass('public.familias_articulos'), to_regclass('public.grupos_articulos'), to_regclass('public.v_grupos_articulos')) is not null or to_regclass('public.v_familias_articulos') is not null
     or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'fn\_familia%' or proname like 'fn\_grupo\_%' or proname in ('fn_articulo_familia_copia', 'fn_catalogo_normalizar')))
     or exists (select 1 from pg_attribute where attrelid = 'public.articulos'::regclass and attname in ('familia_id', 'grupo_id') and not attisdropped)
     or exists (select 1 from pg_trigger where tgrelid = 'public.articulos'::regclass and not tgisinternal) then
    raise exception 'ENSAYO FALLA (%): queda algo', vuelta; end if;
  if exists (select 1 from unnest(array['public.respaldo_vuelta_24110000_familias', 'public.respaldo_vuelta_24110000_grupos', 'public.respaldo_vuelta_24110000_articulos']::regclass[]) t
             where has_table_privilege('authenticated', t, 'select') or has_table_privilege('anon', t, 'select')
                or not (select relrowsecurity from pg_class where oid = t)) then
    raise exception 'ENSAYO FALLA (%): el respaldo se puede leer desde la app', vuelta; end if;
  if has_function_privilege('authenticated', 'public.fn_articulo_fila(jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.fn_articulo_guardar(uuid, jsonb, uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.fn_articulos_importar(uuid, jsonb, uuid, text)', 'execute') then
    raise exception 'ENSAYO FALLA (%): los permisos de las funciones de artículos no son los de antes', vuelta; end if;
end $$;

-- 1. Operar con la migración.
select pg_temp.fam(10, '{"codigo": "01", "nombre": "Repuestos ficticios"}');
select pg_temp.fam(11, jsonb_build_object('codigo', '01-01', 'nombre', 'Lámparas', 'familia_padre_id', (select id from public.familias_articulos where codigo = '01')));
select pg_temp.fam(12, '{"nombre": "Sin artículos ficticia"}');
select pg_temp.art(10, jsonb_build_object('codigo', '9001-A', 'descripcion', 'A', 'familia_id', (select id from public.familias_articulos where codigo = '01-01')));
select pg_temp.gru(10, '{"codigo": "007", "nombre": "Grupo ficticio"}');
select pg_temp.art(11, jsonb_build_object('codigo', '9001-B', 'descripcion', 'B', 'grupo_id', (select id from public.grupos_articulos where codigo = '007')));
-- Un artículo de Líder con la familia y el grupo puestos en la app.
create function pg_temp.imp(clave int, filas jsonb) returns jsonb language plpgsql as $$ begin
  return public.fn_articulos_importar(('00000000-0000-0000-0000-0000e11040' || clave)::uuid, filas, '00000000-0000-0000-0000-0000000e1101'); end $$;
select pg_temp.imp(10, '[{"codigo": "9001-L", "descripcion": "L"}]');
select pg_temp.art(12, jsonb_build_object('codigo', '9001-L', 'descripcion', 'L', 'familia_id', (select id from public.familias_articulos where codigo = '01'),
  'grupo_id', (select id from public.grupos_articulos where codigo = '007')));
select pg_temp.imp(11, '[{"codigo": "9001-L", "descripcion": "L", "familia_codigo": "01-01"}]');
select pg_temp.espera('importar no pisa', (select familia_codigo from public.articulos where codigo = '9001-L'), '01');
create temp table n as select count(*) as eventos from public.eventos;

-- 2. Vuelta: los artículos conservan su familia como texto; las familias y su árbol, en el respaldo.
\i supabase/vueltas/vuelta_20261224110000_familias_y_grupos_articulos.sql
select pg_temp.sin_rastro(1);
select pg_temp.espera('textos tras la 1.ª vuelta', pg_temp.textos(), '9001-A=01-01/Lámparas · 9001-B=-/- · 9001-L=01/Repuestos ficticios');
select pg_temp.espera('eventos', (select count(*) from public.eventos)::text, (select eventos from n)::text);
select pg_temp.espera('respaldo', (select count(*) || '|' || count(familia_padre_id) from public.respaldo_vuelta_24110000_familias), '3|1');
select pg_temp.espera('respaldo de los grupos', (select string_agg(g.nombre || ' > ' || a.codigo, ', ' order by a.codigo) from public.respaldo_vuelta_24110000_grupos g join public.respaldo_vuelta_24110000_articulos a on a.grupo_id = g.id), 'Grupo ficticio > 9001-B, Grupo ficticio > 9001-L');

-- 3. Operar como antes de la migración: textos libres, repetidos y distintos.
select pg_temp.imp(12, '[{"codigo": "9001-L", "descripcion": "L", "familia_codigo": "01-01", "familia_nombre": "Lámparas"}]');
select pg_temp.espera('sin la migración, importar vuelve a cambiar la familia', (select familia_codigo from public.articulos where codigo = '9001-L'), '01-01');
select pg_temp.art(20, '{"codigo": "9001-C", "descripcion": "C", "familia_nombre": "Filtros ficticios"}');
select pg_temp.art(21, '{"codigo": "9001-D", "descripcion": "D", "familia_nombre": "FILTROS  ficticios"}');
select pg_temp.art(22, '{"codigo": "9001-E", "descripcion": "E", "familia_nombre": "lamparas"}');
select pg_temp.art(23, '{"codigo": "9001-F", "descripcion": "F", "familia_codigo": "02", "familia_nombre": "Lámparas"}');
select pg_temp.art(24, '{"codigo": "9001-G", "descripcion": "G", "familia_codigo": "03"}');
create temp table antes as select id, familia_codigo, familia_nombre from public.articulos;

-- 4. Reaplicar: convierte sin perder nada.
\i supabase/migrations/20261224110000_familias_y_grupos_articulos.sql
select pg_temp.espera('conversión', pg_temp.textos(), '9001-A=01-01/Lámparas · 9001-B=-/- · 9001-C=-/' || (select nombre from public.familias_articulos where nombre_norm = 'filtros ficticios')
  || ' · 9001-D=-/' || (select nombre from public.familias_articulos where nombre_norm = 'filtros ficticios') || ' · 9001-E=01-01/Lámparas · 9001-F=02/Lámparas (02) · 9001-G=03/03 · 9001-L=01-01/Lámparas');
select pg_temp.espera('familias creadas', (select count(*) from public.familias_articulos)::text, '4');
select pg_temp.espera('originales guardados', (select string_agg(o ->> 'familia_nombre', ',' order by (o ->> 'articulo_id')::bigint) from public.eventos e, jsonb_array_elements(e.datos -> 'originales') o
  where e.tipo = 'familias_articulos_convertir'), (select string_agg(familia_nombre, ',' order by id) from antes where familia_codigo is not null or familia_nombre is not null));

select pg_temp.espera('los grupos no vuelven solos', (select count(*) from public.grupos_articulos)::text, '0');

-- 5. Operar y segunda vuelta: el respaldo conserva lo de la primera y añade lo nuevo.
select pg_temp.fam(30, jsonb_build_object('id', (select id from public.familias_articulos where codigo = '02'), 'nombre', 'Tubos ficticios'));
select pg_temp.gru(30, '{"nombre": "Otro grupo ficticio"}');
\i supabase/vueltas/vuelta_20261224110000_familias_y_grupos_articulos.sql
select pg_temp.sin_rastro(2);
select pg_temp.espera('último cambio en los textos', (select familia_codigo || '/' || familia_nombre from public.articulos where codigo = '9001-F'), '02/Tubos ficticios');
select pg_temp.espera('respaldo de las dos vueltas', (select count(*) || '|' || count(distinct copiado_en::text) from public.respaldo_vuelta_24110000_familias), '7|7');
select pg_temp.espera('respaldo de los grupos en las dos vueltas', (select count(*) from public.respaldo_vuelta_24110000_grupos)::text, '2');
select pg_temp.art(40, '{"codigo": "9001-H", "descripcion": "H", "familia_nombre": "Texto libre otra vez"}');
do $$ begin raise notice 'ENSAYO CORRECTO: dos vueltas, conversión sin perder textos y permisos como antes'; end $$;
rollback;
