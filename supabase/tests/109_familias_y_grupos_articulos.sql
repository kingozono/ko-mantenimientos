-- Familias y grupos/modelos de artículos (24/12/2026): tabla propia en árbol, artículos relacionados por familia_id, copia de lectura en
-- articulos.familia_codigo y familia_nombre, permisos, alta a mano e importación sin crear familias en silencio.
-- Todo se hace con las funciones que usa la app. Solo usuarios, artículos y familias ficticios.
begin;
create extension if not exists pgtap with schema extensions;
select plan(112);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000109a1'), ('00000000-0000-0000-0000-0000000109a2'),
  ('00000000-0000-0000-0000-0000000109a3'), ('00000000-0000-0000-0000-0000000109a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000109a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000109a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000109a3', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000109a4', 'Oficina de baja', 'oficina', false);

create temp table k (n text primary key, v text);
grant all on k to authenticated;
-- Actúa como esa persona, con el rol de la app. El resultado (o el error) queda en k.
create function pg_temp.hacer(p_quien int, p_nombre text, p_sql text) returns void language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000109a%s","role":"authenticated"}', p_quien), true);
  execute 'set local role authenticated';
  begin execute p_sql into r; exception when others then r := sqlerrm; end;
  execute 'reset role';
  insert into k values (p_nombre, r);
end $$;
create function pg_temp.fam(p_quien int, p_nombre text, p_n int, p_datos jsonb) returns void language sql as $$
  select pg_temp.hacer(p_quien, p_nombre, format('select public.fn_familia_articulos_guardar(%L, %L)::text', '00000000-0000-0000-0000-' || lpad('109b' || p_n, 12, '0'), p_datos)) $$;
create function pg_temp.art(p_quien int, p_nombre text, p_n int, p_datos jsonb) returns void language sql as $$
  select pg_temp.hacer(p_quien, p_nombre, format('select public.fn_articulo_guardar(%L, %L)::text', '00000000-0000-0000-0000-' || lpad('109c' || p_n, 12, '0'), p_datos)) $$;
create function pg_temp.imp(p_quien int, p_nombre text, p_n int, p_filas jsonb) returns void language sql as $$
  select pg_temp.hacer(p_quien, p_nombre, format('select public.fn_articulos_importar(%L, %L)::text', '00000000-0000-0000-0000-' || lpad('109d' || p_n, 12, '0'), p_filas)) $$;
create function pg_temp.v(p text) returns text language sql as $$ select v from k where n = p $$;
create function pg_temp.id(p text) returns bigint language sql as $$ select v::bigint from k where n = p $$;
create function pg_temp.de(p_codigo text) returns text language sql as $$
  select concat_ws('|', a.familia_id = f.id, coalesce(a.familia_codigo, '-'), coalesce(a.familia_nombre, '-'))
  from public.articulos a left join public.familias_articulos f on f.id = a.familia_id where a.codigo = p_codigo $$;

-- ===== Crear =====
select pg_temp.fam(1, 'rep', 1, '{"codigo": "01", "nombre": "  Repuestos   ficticios "}');
select is((select codigo || '|' || nombre || '|' || activo from public.familias_articulos where id = pg_temp.id('rep')), '01|Repuestos ficticios|true',
  '1. la oficina crea una familia: conserva el cero a la izquierda y quita los espacios sobrantes');
select is((select creado_por::text from public.familias_articulos where id = pg_temp.id('rep')), '00000000-0000-0000-0000-0000000109a1', '2. queda quién la creó');
select pg_temp.fam(2, 'lam', 2, jsonb_build_object('codigo', '01-01', 'nombre', 'Lámparas', 'familia_padre_id', pg_temp.id('rep')));
select is((select familia_padre_id from public.familias_articulos where id = pg_temp.id('lam')), pg_temp.id('rep'), '3. administración crea otra que cuelga de ella');
select pg_temp.fam(1, 'sin', 3, '{"nombre": "Sin código ficticia"}');
select pg_temp.fam(1, 'sin2', 4, '{"nombre": "Otra sin código", "codigo": " "}');
select is((select count(*)::int from public.familias_articulos where codigo is null), 2, '4. el código es opcional y puede faltar en varias');

-- Reintentos
select pg_temp.fam(1, 'rep_otra_vez', 1, '{"codigo": "01", "nombre": "  Repuestos   ficticios "}');
select is(pg_temp.v('rep_otra_vez'), pg_temp.v('rep'), '5. repetir la misma petición devuelve la misma familia');
select is((select count(*)::int from public.familias_articulos), 4, '6. y no la duplica');
select is((select count(*)::int from public.eventos where tipo = 'familia_articulos_guardar'), 4, '7. con un evento por familia');
select pg_temp.fam(1, 'clave_mal', 1, '{"nombre": "Otra cosa"}');
select matches(pg_temp.v('clave_mal'), 'ya se usó con otros datos', '8. la misma clave con otros datos se rechaza');

-- Nombres repetidos
select pg_temp.fam(1, 'igual', 5, jsonb_build_object('nombre', ' LAMPARAS ', 'familia_padre_id', pg_temp.id('rep')));
select is(pg_temp.v('igual'), 'Ya hay una familia «LAMPARAS» en ese mismo sitio', '9. no se repite un nombre en el mismo sitio, sin mirar mayúsculas, tildes ni espacios');
select pg_temp.fam(1, 'igual_raiz', 6, '{"nombre": "repuestos  FICTICIOS"}');
select is(pg_temp.v('igual_raiz'), 'Ya hay una familia «repuestos FICTICIOS» en ese mismo sitio', '10. tampoco entre las que no cuelgan de ninguna');
select pg_temp.fam(1, 'lam_raiz', 7, '{"codigo": "9", "nombre": "Lámparas"}');
select matches(pg_temp.v('lam_raiz'), '^[0-9]+$', '11. en otro sitio del árbol sí puede llamarse igual');
select throws_ok(format($$insert into public.familias_articulos (nombre, familia_padre_id) values ('lamparas', %s)$$, pg_temp.id('rep')), '23505', null,
  '12. la propia tabla lo impide, no solo la función');
select pg_temp.fam(1, 'cod', 8, '{"codigo": "01", "nombre": "Distinta"}');
select is(pg_temp.v('cod'), 'El código 01 ya es de la familia «Repuestos ficticios»', '13. el código no se repite');
select pg_temp.fam(1, 'vacio', 9, '{"nombre": "   "}');
select is(pg_temp.v('vacio'), 'La familia necesita un nombre', '14. el nombre es obligatorio');
select pg_temp.fam(1, 'raro', 10, '{"nombre": "X", "color": "rojo"}');
select is(pg_temp.v('raro'), 'La familia trae campos desconocidos', '15. un campo desconocido se rechaza');
select pg_temp.fam(1, 'padre_no', 11, '{"nombre": "X", "familia_padre_id": 0}');
select is(pg_temp.v('padre_no'), 'La familia de la que cuelga no existe', '16. la familia de la que cuelga tiene que existir');
select is(array[public.fn_catalogo_normalizar('  Ñandú  ÁRBOL ' || chr(160) || 'x'), public.fn_catalogo_normalizar('n' || chr(771) || 'andu' || chr(769) || ' arbol x')],
  array['nandu arbol x', 'nandu arbol x'], '17. la normalización da lo mismo con las tildes compuestas o sueltas');

-- ===== Ciclos =====
select pg_temp.fam(1, 'uv', 12, jsonb_build_object('codigo', '01-01-02', 'nombre', 'Ultravioleta ficticia', 'familia_padre_id', pg_temp.id('lam')));
select pg_temp.fam(1, 'ciclo', 13, jsonb_build_object('id', pg_temp.id('rep'), 'familia_padre_id', pg_temp.id('uv')));
select matches(pg_temp.v('ciclo'), 'no puede colgar de sí misma ni de una familia que cuelga de ella', '18. no puede colgar de una nieta suya');
select pg_temp.fam(1, 'ciclo1', 14, jsonb_build_object('id', pg_temp.id('rep'), 'familia_padre_id', pg_temp.id('rep')));
select matches(pg_temp.v('ciclo1'), 'no puede colgar de sí misma', '19. ni de sí misma');
select throws_ok(format('update public.familias_articulos set familia_padre_id = %s where id = %s', pg_temp.id('uv'), pg_temp.id('rep')), 'P0001', null, '20. tampoco escribiendo en la tabla');

-- ===== Permisos =====
select pg_temp.fam(3, 'tec', 15, '{"nombre": "Del técnico"}');
select is(pg_temp.v('tec'), 'Solo oficina y administración crean o cambian familias de artículos', '21. el técnico no crea familias');
select pg_temp.hacer(3, 'tec_autor', $$select public.fn_familia_articulos_guardar('00000000-0000-0000-0000-00000109b016', '{"nombre": "Del técnico"}', '00000000-0000-0000-0000-0000000109a2')::text$$);
select is(pg_temp.v('tec_autor'), 'Solo oficina y administración crean o cambian familias de artículos', '22. ni haciéndose pasar por otra persona');
select pg_temp.fam(4, 'baja', 17, '{"nombre": "De baja"}');
select is(pg_temp.v('baja'), 'Usuario sin perfil activo', '23. quien está de baja, tampoco');
select pg_temp.hacer(3, 'tec_lee', 'select count(*)::text from public.v_familias_articulos');
select is(pg_temp.v('tec_lee'), '6', '24. el técnico las lee');
select pg_temp.hacer(4, 'baja_lee', 'select count(*)::text from public.v_familias_articulos');
select is(pg_temp.v('baja_lee'), '0', '25. quien está de baja no ve ninguna');
select pg_temp.hacer(2, 'directo', $$insert into public.familias_articulos (nombre) values ('A mano') returning id::text$$);
select matches(pg_temp.v('directo'), 'permission denied', '26. nadie escribe directamente en la tabla, ni administración');
select ok(not has_table_privilege('anon', 'public.familias_articulos', 'select') and not has_table_privilege('anon', 'public.v_familias_articulos', 'select')
  and not has_function_privilege('anon', 'public.fn_familia_articulos_guardar(uuid, jsonb, uuid, text)', 'execute'), '27. anon, nada');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('fn_catalogo_normalizar', 'fn_familia_sin_ciclos', 'fn_articulo_familia_copia', 'fn_familia_refrescar_copia', 'fn_familia_buscar', 'fn_grupo_buscar', 'fn_articulo_fila')
             and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0, '28. las funciones internas no se llaman desde la app');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
             and (p.proname like 'fn\_familia%' or p.proname like 'fn\_articulo%' or p.proname like 'fn\_grupo\_%' or p.proname = 'fn_catalogo_normalizar') and not ('search_path=""' = any (p.proconfig))), 0, '29. todas con search_path vacío');

-- ===== Artículos a mano =====
select pg_temp.art(1, 'a1', 1, jsonb_build_object('codigo', '09001901', 'descripcion', 'Lámpara ficticia', 'familia_id', pg_temp.id('lam')));
select is(pg_temp.de('09001901'), 't|01-01|Lámparas', '30. el artículo se guarda con la familia por su número, y su copia de lectura');
select pg_temp.art(1, 'a2', 2, '{"codigo": "09001902", "descripcion": "Pieza ficticia", "familia_nombre": "repuestos ficticios", "familia_codigo": null}');
select is(pg_temp.de('09001902'), 't|01|Repuestos ficticios', '31. la app anterior, que manda el texto, sigue guardando si la familia existe');
select pg_temp.art(1, 'a3', 3, '{"codigo": "09001903", "descripcion": "Pieza ficticia", "familia_nombre": "Inventada"}');
select is(pg_temp.v('a3'), 'La familia «Inventada» no existe todavía: créala antes en Datos → Familias de artículos', '32. un texto que no existe se rechaza y lo explica');
select ok(not exists (select 1 from public.articulos where codigo = '09001903') and not exists (select 1 from public.familias_articulos where nombre = 'Inventada'), '33. sin guardar el artículo ni crear la familia');
select pg_temp.art(1, 'a4', 4, '{"codigo": "09001904", "descripcion": "Pieza ficticia", "familia_nombre": "Lamparas"}');
select is(pg_temp.v('a4'), 'Hay 2 familias que se llaman «Lamparas»: indica su código', '34. si hay dos con ese nombre no adivina');
select pg_temp.art(1, 'a5', 5, '{"codigo": "09001901", "descripcion": "Lámpara ficticia nueva", "familia_nombre": "LAMPARAS"}');
select is(pg_temp.de('09001901'), 't|01-01|Lámparas', '35. salvo que el artículo ya esté en una de ellas: se queda en la suya');
select pg_temp.art(1, 'a6', 6, '{"codigo": "09001902", "descripcion": "Pieza ficticia", "familia_id": 0}');
select is(pg_temp.v('a6'), 'La familia elegida no existe o está desactivada', '36. un número de familia que no existe se rechaza');
select pg_temp.art(1, 'a7', 7, '{"codigo": "09001902", "descripcion": "Pieza ficticia", "familia_id": null}');
select is(pg_temp.de('09001902'), '-|-', '37. se puede dejar sin familia');
select pg_temp.art(3, 'a8', 8, jsonb_build_object('codigo', '09001908', 'descripcion', 'X', 'familia_id', pg_temp.id('lam')));
select is(pg_temp.v('a8'), 'Solo oficina y administración dan de alta o cambian artículos', '38. los permisos de los artículos no cambian');

-- ===== Editar: la copia sigue a la familia =====
create temp table fecha as select actualizado_en from public.articulos where codigo = '09001901';
select pg_temp.fam(1, 'renombrar', 20, jsonb_build_object('id', pg_temp.id('lam'), 'codigo', '01-09', 'nombre', 'Lámparas y tubos'));
select is(pg_temp.de('09001901'), 't|01-09|Lámparas y tubos', '39. al cambiar el nombre o el código, sus artículos lo enseñan');
select is((select familia_padre_id from public.familias_articulos where id = pg_temp.id('lam')), pg_temp.id('rep'), '40. lo que no se manda no cambia');
update public.articulos set familia_nombre = 'Escrito a mano' where codigo = '09001901';
select is(pg_temp.de('09001901'), 't|01-09|Lámparas y tubos', '41. la copia no se puede separar de su familia');
select is((select datos -> 'antes' ->> 'nombre' || ' > ' || (datos -> 'despues' ->> 'nombre') from public.eventos where tipo = 'familia_articulos_guardar' and datos -> 'despues' ->> 'codigo' = '01-09'),
  'Lámparas > Lámparas y tubos', '42. el evento guarda el antes y el después');
select pg_temp.fam(1, 'no_existe', 21, '{"id": 0, "nombre": "X"}');
select is(pg_temp.v('no_existe'), 'La familia no existe', '43. no se edita una que no existe');

-- ===== Desactivar =====
select pg_temp.fam(1, 'des_padre', 22, jsonb_build_object('id', pg_temp.id('lam'), 'activo', false));
select is(pg_temp.v('des_padre'), 'De «Lámparas y tubos» cuelga 1 familia activa: desactívala antes o cámbiala de sitio', '44. con familias activas debajo no se desactiva');
select pg_temp.fam(1, 'des_uv', 23, jsonb_build_object('id', pg_temp.id('uv'), 'activo', false));
select pg_temp.fam(1, 'des_lam', 24, jsonb_build_object('id', pg_temp.id('lam'), 'activo', false));
select is((select activo from public.familias_articulos where id = pg_temp.id('lam')), false, '45. una familia en uso se desactiva, no se borra');
select is(pg_temp.de('09001901'), 't|01-09|Lámparas y tubos', '46. y sus artículos la conservan');
select is((select articulos from public.v_familias_articulos where id = pg_temp.id('lam')), 1, '47. la lista dice cuántos artículos tiene');
select pg_temp.art(1, 'a9', 9, jsonb_build_object('codigo', '09001902', 'descripcion', 'Pieza ficticia', 'familia_id', pg_temp.id('lam')));
select is(pg_temp.v('a9'), 'La familia elegida no existe o está desactivada', '48. no se pone una desactivada a otro artículo');
select pg_temp.art(1, 'a10', 10, jsonb_build_object('codigo', '09001901', 'descripcion', 'Lámpara cambiada', 'familia_id', pg_temp.id('lam')));
select is(pg_temp.v('a10'), (select id::text from public.articulos where codigo = '09001901'), '49. pero el que ya la tenía se puede seguir editando');
select pg_temp.fam(1, 'uv_sola', 25, jsonb_build_object('id', pg_temp.id('uv'), 'activo', true));
select is(pg_temp.v('uv_sola'), 'La familia de la que cuelga, «Lámparas y tubos», está desactivada', '50. no se activa una que cuelga de una desactivada');
select pg_temp.fam(1, 'act_lam', 26, jsonb_build_object('id', pg_temp.id('lam'), 'activo', true));
select is((select activo from public.familias_articulos where id = pg_temp.id('lam')), true, '51. se puede volver a activar');

-- ===== Importar =====
select pg_temp.imp(1, 'i1', 1, '[
  {"codigo": "09001911", "descripcion": "A", "familia_codigo": "01-09", "familia_nombre": "Como la llame Líder"},
  {"codigo": "09001912", "descripcion": "B", "familia_nombre": "SIN CODIGO FICTICIA"},
  {"codigo": "09001913", "descripcion": "C"}]');
select is(pg_temp.v('i1'), '{"nuevos": 3, "sin_cambios": 0, "actualizados": 0}', '52. importa con familias que existen');
select is(pg_temp.de('09001911') || ' ' || pg_temp.de('09001912') || ' ' || pg_temp.de('09001913'), 't|01-09|Lámparas y tubos t|-|Sin código ficticia -|-',
  '53. con código manda el código; sin código, el nombre; y sin nada, sin familia');
select is((select nombre from public.familias_articulos where id = pg_temp.id('lam')), 'Lámparas y tubos', '54. importar no cambia el nombre de una familia');
select pg_temp.imp(1, 'i2', 2, '[
  {"codigo": "09001914", "descripcion": "D", "familia_codigo": "77", "familia_nombre": "Nueva ficticia"},
  {"codigo": "09001915", "descripcion": "E", "familia_nombre": "Otra nueva"},
  {"codigo": "09001911", "descripcion": "Cambiada"}]');
select is(pg_temp.v('i2'), 'El fichero trae familias que no existen todavía: 77 Nueva ficticia, Otra nueva. Créalas antes de importar. No se ha guardado nada', '55. una familia que no existe no se crea en silencio: dice cuáles faltan');
select ok(not exists (select 1 from public.articulos where codigo in ('09001914', '09001915')) and (select descripcion from public.articulos where codigo = '09001911') = 'A'
  and not exists (select 1 from public.familias_articulos where codigo = '77'), '56. y no guarda nada del fichero');
select pg_temp.fam(1, 'f77', 30, '{"codigo": "77", "nombre": "Nueva ficticia"}');
select pg_temp.fam(1, 'otra_nueva', 31, '{"nombre": "Otra nueva"}');
select pg_temp.imp(1, 'i3', 3, '[
  {"codigo": "09001914", "descripcion": "D", "familia_codigo": "77", "familia_nombre": "Nueva ficticia"},
  {"codigo": "09001915", "descripcion": "E", "familia_nombre": "Otra nueva"},
  {"codigo": "09001911", "descripcion": "A"},
  {"codigo": "09001901", "descripcion": "Lámpara cambiada", "familia_nombre": "Lamparas y  tubos"}]');
select is(pg_temp.v('i3'), '{"nuevos": 2, "sin_cambios": 1, "actualizados": 1}', '57. una vez creadas, el mismo fichero entra; el manual pasa a ser de Líder');
select is(pg_temp.de('09001911') || ' ' || pg_temp.de('09001914'), 't|01-09|Lámparas y tubos t|77|Nueva ficticia', '58. lo que no trae familia conserva la que tenía');
select pg_temp.imp(1, 'i4', 4, '[{"codigo": "09001915", "descripcion": "E", "familia_nombre": "OTRA  NUEVA"}]');
select is(pg_temp.v('i4'), '{"nuevos": 0, "sin_cambios": 1, "actualizados": 0}', '59. el mismo nombre escrito de otra manera no cuenta como cambio');
select pg_temp.fam(1, 'des77', 32, jsonb_build_object('id', pg_temp.id('f77'), 'activo', false));
select pg_temp.imp(1, 'i5', 5, '[{"codigo": "09001916", "descripcion": "F", "familia_codigo": "77"}]');
select is(pg_temp.de('09001916'), 't|77|Nueva ficticia', '60. un fichero sí puede traer una desactivada: así el respaldo se puede volver a cargar');
select pg_temp.imp(1, 'i6', 6, '[{"codigo": "09001917", "descripcion": "G", "familia_id": 0}]');
select is(pg_temp.v('i6'), 'El fichero trae un número interno de familia o de grupo/modelo que no existe. No se ha guardado nada', '61. un número interno que no existe se rechaza');
select pg_temp.imp(1, 'i1b', 1, '[
  {"codigo": "09001911", "descripcion": "A", "familia_codigo": "01-09", "familia_nombre": "Como la llame Líder"},
  {"codigo": "09001912", "descripcion": "B", "familia_nombre": "SIN CODIGO FICTICIA"},
  {"codigo": "09001913", "descripcion": "C"}]');
select is(pg_temp.v('i1b'), pg_temp.v('i1'), '62. reintentar una importación devuelve lo mismo');
select is((select count(*)::int from public.eventos where tipo = 'familias_articulos_convertir'), 0, '63. sin artículos que convertir, la migración no deja ningún evento');

-- ===== Grupos/modelos de artículos =====
create function pg_temp.gru(p_quien int, p_nombre text, p_n int, p_datos jsonb) returns void language sql as $$
  select pg_temp.hacer(p_quien, p_nombre, format('select public.fn_grupo_articulos_guardar(%L, %L)::text', '00000000-0000-0000-0000-' || lpad('109e' || p_n, 12, '0'), p_datos)) $$;
create function pg_temp.g(p_codigo text) returns text language sql as $$
  select concat_ws('|', a.familia_codigo, coalesce(g.codigo, '-'), coalesce(g.nombre, '-')) from public.articulos a left join public.grupos_articulos g on g.id = a.grupo_id where a.codigo = p_codigo $$;
select pg_temp.gru(1, 'g1', 1, jsonb_build_object('codigo', '007', 'nombre', ' Grupo  ficticio A ', 'familia_id', pg_temp.id('rep')));
select is((select concat_ws('|', codigo, nombre, familia_id = pg_temp.id('rep'), activo, right(creado_por::text, 2)) from public.grupos_articulos where id = pg_temp.id('g1')), '007|Grupo ficticio A|t|t|a1',
  '64. la oficina crea un grupo/modelo, con familia opcional y su autoría');
select pg_temp.gru(1, 'g1b', 1, jsonb_build_object('codigo', '007', 'nombre', ' Grupo  ficticio A ', 'familia_id', pg_temp.id('rep')));
select is(pg_temp.v('g1b') || ' ' || (select count(*) from public.grupos_articulos) || ' ' || (select count(*) from public.eventos where tipo = 'grupo_articulos_guardar'), pg_temp.v('g1') || ' 1 1', '65. un reintento no lo duplica');
select pg_temp.gru(2, 'g2', 2, '{"nombre": "Grupo B"}');
select matches(pg_temp.v('g2'), '^[0-9]+$', '66. administración crea otro sin código ni familia');
select pg_temp.gru(1, 'g3', 3, '{"nombre": "GRUPO FICTICIO a"}');
select is(pg_temp.v('g3'), 'Ya hay un grupo/modelo «GRUPO FICTICIO a»', '67. el nombre no se repite');
select throws_ok($$insert into public.grupos_articulos (nombre) values ('grupo b')$$, '23505', null, '68. tampoco escribiendo en la tabla');
select pg_temp.gru(1, 'g4', 4, '{"nombre": "Otro", "codigo": "007"}');
select is(pg_temp.v('g4'), 'El código 007 ya es del grupo/modelo «Grupo ficticio A»', '69. ni el código');
select pg_temp.gru(1, 'g5', 5, '{"nombre": "Otro", "familia_id": 0}');
select is(pg_temp.v('g5'), 'La familia elegida no existe o está desactivada', '70. la familia, si se pone, tiene que existir');
select pg_temp.gru(3, 'g6', 6, '{"nombre": "Del técnico"}');
select is(pg_temp.v('g6'), 'Solo oficina y administración crean o cambian grupos/modelos de artículos', '71. el técnico no los crea');
select pg_temp.hacer(3, 'g_lee', 'select count(*)::text from public.v_grupos_articulos');
select is(pg_temp.v('g_lee'), '2', '72. pero los lee');
select pg_temp.hacer(4, 'g_baja', 'select count(*)::text from public.v_grupos_articulos');
select is(pg_temp.v('g_baja'), '0', '73. quien está de baja, no');
select pg_temp.hacer(2, 'g_directo', $$insert into public.grupos_articulos (nombre) values ('A mano') returning id::text$$);
select ok(pg_temp.v('g_directo') like '%permission denied%' and not has_table_privilege('anon', 'public.grupos_articulos', 'select')
  and not has_table_privilege('anon', 'public.v_grupos_articulos', 'select') and not has_function_privilege('anon', 'public.fn_grupo_articulos_guardar(uuid, jsonb, uuid, text)', 'execute'), '74. nadie escribe directamente; anon, nada');

select pg_temp.art(1, 'ga1', 20, jsonb_build_object('codigo', '09001950', 'descripcion', 'X', 'familia_id', pg_temp.id('lam'), 'grupo_id', pg_temp.id('g1')));
select is(pg_temp.g('09001950'), '01-09|007|Grupo ficticio A', '75. un artículo tiene su familia y su grupo, aunque el grupo sea de otra familia');
select pg_temp.art(1, 'ga2', 21, jsonb_build_object('codigo', '09001950', 'descripcion', 'X2', 'familia_nombre', 'Lámparas y tubos'));
select is(pg_temp.g('09001950'), '01-09|007|Grupo ficticio A', '76. la app anterior, que no conoce el grupo, no lo borra al guardar');
select pg_temp.art(1, 'ga3', 22, jsonb_build_object('codigo', '09001950', 'descripcion', 'X2', 'familia_id', null, 'grupo_id', pg_temp.id('g2')));
select is(pg_temp.g('09001950'), '-|Grupo B', '77. se cambia el grupo y se quita la familia por separado');
select pg_temp.art(1, 'ga4', 23, '{"codigo": "09001950", "descripcion": "X2", "grupo_nombre": "Inventado"}');
select is(pg_temp.v('ga4'), 'El grupo/modelo «Inventado» no existe todavía: créalo antes en Datos → Grupos/modelos de artículos', '78. un grupo que no existe se rechaza');
select is((select articulos from public.v_grupos_articulos where id = pg_temp.id('g2')), 1, '79. la lista dice cuántos artículos tiene');

select pg_temp.imp(1, 'gi1', 20, '[{"codigo": "09001951", "descripcion": "A", "grupo_codigo": "007"}, {"codigo": "09001952", "descripcion": "B", "familia_codigo": "01", "grupo_nombre": "GRUPO b"}, {"codigo": "09001950", "descripcion": "X2"}]');
select is(pg_temp.g('09001951') || ' ' || pg_temp.g('09001952') || ' ' || pg_temp.g('09001950'), '007|Grupo ficticio A 01|-|Grupo B -|Grupo B', '80. importa el grupo por código o nombre; si el fichero no lo trae, conserva el que tenía');
select pg_temp.imp(1, 'gi2', 21, '[{"codigo": "09001953", "descripcion": "A", "grupo_codigo": "88", "grupo_nombre": "Nuevo"}]');
select ok(pg_temp.v('gi2') = 'El fichero trae grupos/modelos que no existen todavía: 88 Nuevo. Créalos antes de importar. No se ha guardado nada'
  and not exists (select 1 from public.articulos where codigo = '09001953') and not exists (select 1 from public.grupos_articulos where codigo = '88'), '81. un grupo nuevo no se crea en silencio ni se importa nada');
select pg_temp.imp(1, 'gi3', 22, '[{"codigo": "09001951", "descripcion": "A", "grupo_nombre": "grupo FICTICIO a"}]');
select is(pg_temp.v('gi3'), '{"nuevos": 0, "sin_cambios": 1, "actualizados": 0}', '82. el mismo grupo escrito de otra manera no es un cambio');

select pg_temp.gru(1, 'g_des', 30, jsonb_build_object('id', pg_temp.id('g1'), 'activo', false));
select is((select activo from public.grupos_articulos where id = pg_temp.id('g1'))::text || ' ' || pg_temp.g('09001951'), 'false 007|Grupo ficticio A', '83. se desactiva sin quitárselo a sus artículos');
select pg_temp.art(1, 'ga5', 24, jsonb_build_object('codigo', '09001954', 'descripcion', 'Nuevo', 'grupo_id', pg_temp.id('g1')));
select is(pg_temp.v('ga5'), 'El grupo/modelo elegido no existe o está desactivado', '84. y ya no se puede poner a otro');
select pg_temp.gru(1, 'g_nom', 31, jsonb_build_object('id', pg_temp.id('g2'), 'nombre', 'Grupo C'));
select is((select datos -> 'antes' ->> 'nombre' || ' > ' || (datos -> 'despues' ->> 'nombre') from public.eventos where tipo = 'grupo_articulos_guardar' and datos -> 'despues' ->> 'nombre' = 'Grupo C'), 'Grupo B > Grupo C', '85. el evento guarda el antes y el después');
select is((select count(*)::int from pg_constraint where contype = 'f' and (conrelid = 'public.grupos_articulos'::regclass and confrelid = 'public.modelos_equipos'::regclass
  or conrelid = 'public.modelos_equipos'::regclass and confrelid = 'public.grupos_articulos'::regclass)), 0, '86. no tienen relación con los modelos de equipos');

-- ===== Artículos de Líder: en la app solo se cambian su familia y su grupo =====
create function pg_temp.imp_cambiar(p_nombre text, p_n int, p_filas jsonb) returns void language sql as $$
  select pg_temp.hacer(1, p_nombre, format('select public.fn_articulos_importar(%L, %L, p_cambiar_apartados => true)::text', '00000000-0000-0000-0000-' || lpad('109d' || p_n, 12, '0'), p_filas)) $$;
create function pg_temp.todo(p_codigo text) returns jsonb language sql as $$
  select to_jsonb(a) - array['familia_id', 'grupo_id', 'familia_codigo', 'familia_nombre', 'actualizado_en'] from public.articulos a where a.codigo = p_codigo $$;
select pg_temp.gru(1, 'g_x', 40, '{"codigo": "20", "nombre": "Grupo X"}');
select pg_temp.gru(1, 'g_y', 41, '{"codigo": "21", "nombre": "Grupo Y"}');
select pg_temp.imp(1, 'l0', 30, '[{"codigo": "09001960", "descripcion": "De Líder", "pvp_centimos": 1000, "iva_porcentaje": 21, "es_servicio": false, "unidad": "UD"}]');
create temp table lider as select pg_temp.todo('09001960') as antes;
select pg_temp.art(1, 'l1', 30, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'familia_id', pg_temp.id('lam'), 'grupo_id', pg_temp.id('g_x')));
select is(pg_temp.g('09001960'), '01-09|20|Grupo X', '87. a un artículo de Líder se le ponen familia y grupo en la app');
select is(pg_temp.todo('09001960'), (select antes from lider), '88. sin tocar nada más: sigue siendo de Líder, con su precio, su IVA y su fecha de importación');
select pg_temp.art(1, 'l2', 31, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'grupo_id', pg_temp.id('g_y')));
select is(pg_temp.g('09001960'), '01-09|21|Grupo Y', '89. mandando solo el grupo, la familia se queda');
select pg_temp.art(1, 'l3', 32, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'familia_id', pg_temp.id('rep')));
select is(pg_temp.g('09001960'), '01|21|Grupo Y', '90. y mandando solo la familia, el grupo se queda');
select pg_temp.art(1, 'l4', 33, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'pvp_centimos', 1, 'grupo_id', pg_temp.id('g_x')));
select is(pg_temp.v('l4'), 'El artículo 09001960 viene de Líder: aquí solo se cambian su familia y su grupo/modelo. Lo demás se corrige en Líder y se vuelve a importar', '91. con otro dato cambiado se rechaza');
select pg_temp.art(1, 'l5', 34, jsonb_build_object('codigo', '09001960', 'descripcion', 'Otra descripción', 'grupo_id', pg_temp.id('g_x')));
select pg_temp.art(1, 'l5b', 35, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'vigente', false, 'grupo_id', pg_temp.id('g_x')));
select ok(pg_temp.v('l5') like '%viene de Líder%' and pg_temp.v('l5b') like '%viene de Líder%' and pg_temp.g('09001960') = '01|21|Grupo Y' and pg_temp.todo('09001960') = (select antes from lider),
  '92. también la descripción o «vigente», y no se guarda ni el grupo');
select pg_temp.art(1, 'l6', 36, '{"codigo": "09001960", "descripcion": "De Líder"}');
select matches(pg_temp.v('l6'), 'viene de Líder', '93. sin familia ni grupo no hay nada que guardar: se rechaza como antes');
select pg_temp.art(3, 'l7', 37, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'grupo_id', pg_temp.id('g_x')));
select is(pg_temp.v('l7'), 'Solo oficina y administración dan de alta o cambian artículos', '94. el técnico tampoco cambia la familia ni el grupo');
select is((select (datos -> 'antes' ->> 'grupo_id')::bigint = pg_temp.id('g_x') and (datos -> 'despues' ->> 'grupo_id')::bigint = pg_temp.id('g_y') from public.eventos
  where clave_operacion = '00000000-0000-0000-0000-000000109c31'), true, '95. queda en un evento, con el antes y el después');

-- Importar no pisa lo puesto en la app
select pg_temp.imp(1, 'n1', 31, '[{"codigo": "09001960", "descripcion": "De Líder", "pvp_centimos": 1100, "familia_codigo": "01-09", "grupo_codigo": "20"}]');
select is(pg_temp.g('09001960') || ' ' || (select pvp_centimos from public.articulos where codigo = '09001960'), '01|21|Grupo Y 1100', '96. el fichero cambia el precio, pero no la familia ni el grupo que ya tenía');
select pg_temp.imp(1, 'n2', 32, '[{"codigo": "09001960", "descripcion": "De Líder", "familia_codigo": "999", "familia_nombre": "Inventada", "grupo_nombre": "Inventado"}]');
select is(pg_temp.v('n2'), '{"nuevos": 0, "sin_cambios": 1, "actualizados": 0}', '97. ni exige crear una familia o un grupo que no se van a poner');
select pg_temp.art(1, 'n3a', 38, jsonb_build_object('codigo', '09001960', 'descripcion', 'De Líder', 'familia_id', null));
select pg_temp.imp(1, 'n3', 33, '[{"codigo": "09001960", "descripcion": "De Líder", "familia_codigo": "01-09", "grupo_codigo": "20"}]');
select is(pg_temp.g('09001960'), '01-09|21|Grupo Y', '98. rellena la que falta y respeta la que hay, cada una por su lado');
select pg_temp.imp_cambiar('n4', 34, '[{"codigo": "09001960", "descripcion": "De Líder", "familia_codigo": "01", "grupo_codigo": "20"}]');
select is(pg_temp.g('09001960'), '01|20|Grupo X', '99. si se pide, cambia las dos');
select pg_temp.imp_cambiar('n5', 35, '[{"codigo": "09001960", "descripcion": "De Líder"}]');
select is(pg_temp.g('09001960'), '01|20|Grupo X', '100. aun pidiéndolo, lo que el fichero no trae no se borra');
select pg_temp.imp_cambiar('n6', 36, '[{"codigo": "09001960", "descripcion": "De Líder", "grupo_nombre": "Inventado"}]');
select matches(pg_temp.v('n6'), 'grupos/modelos que no existen todavía: Inventado', '101. y pidiéndolo, uno que no existe sí se rechaza');
select pg_temp.imp(1, 'n7', 34, '[{"codigo": "09001960", "descripcion": "De Líder", "familia_codigo": "01", "grupo_codigo": "20"}]');
select matches(pg_temp.v('n7'), 'ya se usó con otros datos', '102. la misma clave con la opción cambiada no pasa por un reintento');
select is((select datos ->> 'cambiar_apartados' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000109d34'), 'true', '103. el evento dice si se pidió');
select is((select datos ->> 'peticion' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000109d31'),
  md5(jsonb_build_array('articulos_importar', '[{"codigo": "09001960", "descripcion": "De Líder", "pvp_centimos": 1100, "familia_codigo": "01-09", "grupo_codigo": "20"}]'::jsonb)::text),
  '104. sin pedirlo, la huella es la de antes: un reintento de la app anterior se reconoce');
select ok((select count(*) = 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'fn_articulos_importar')
  and not has_function_privilege('anon', 'public.fn_articulos_importar(uuid, jsonb, uuid, text, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.fn_articulos_importar(uuid, jsonb, uuid, text, boolean)', 'execute'), '105. hay una sola función de importar, con los permisos de siempre');

-- ===== Respaldo: dos familias sin código que se llaman igual en sitios distintos (P1 de Codex, 24/12/2026) =====
select pg_temp.fam(1, 'ig1', 50, jsonb_build_object('nombre', 'Iguales ficticias', 'familia_padre_id', pg_temp.id('rep')));
select pg_temp.fam(1, 'ig2', 51, jsonb_build_object('nombre', 'Iguales ficticias', 'familia_padre_id', pg_temp.id('f_otra')))
from (select pg_temp.fam(1, 'f_otra', 52, '{"nombre": "Otra raíz ficticia"}')) x;
select pg_temp.art(1, 'r1', 50, jsonb_build_object('codigo', '09001970', 'descripcion', 'R', 'familia_id', pg_temp.id('ig2')));
select pg_temp.imp(1, 'r2', 50, '[{"codigo": "09001970", "descripcion": "R"}]');
select pg_temp.imp_cambiar('r3', 51, jsonb_build_array(jsonb_build_object('codigo', '09001970', 'descripcion', 'R', 'familia_nombre', 'Iguales ficticias', 'familia_id', pg_temp.id('ig1'))));
select is((select familia_id from public.articulos where codigo = '09001970'), pg_temp.id('ig1'), '106. con el número interno se repone la que era, no la de hoy que se llama igual');
select pg_temp.imp(1, 'r4', 52, jsonb_build_array(jsonb_build_object('codigo', '09001970', 'descripcion', 'R', 'familia_nombre', 'Iguales ficticias', 'familia_id', pg_temp.id('ig2'))));
select is((select familia_id from public.articulos where codigo = '09001970'), pg_temp.id('ig1'), '107. sin pedir el cambio, tampoco el número pisa la que tiene');
select pg_temp.imp(1, 'r5', 53, jsonb_build_array(jsonb_build_object('codigo', '09001971', 'descripcion', 'R', 'familia_nombre', 'Iguales ficticias', 'familia_id', pg_temp.id('ig2'))));
select is((select familia_id from public.articulos where codigo = '09001971'), pg_temp.id('ig2'), '108. en un artículo que ya no está, también');
select pg_temp.art(1, 'r6', 51, jsonb_build_object('codigo', '09001972', 'descripcion', 'M', 'familia_id', pg_temp.id('ig1')));
select pg_temp.fam(1, 'ig2_des', 53, jsonb_build_object('id', pg_temp.id('ig2'), 'activo', false));
select pg_temp.art(1, 'r7', 52, jsonb_build_object('codigo', '09001972', 'descripcion', 'M', 'familia_id', pg_temp.id('ig2')));
select is(pg_temp.v('r7'), 'La familia elegida no existe o está desactivada', '109. a mano no se elige una desactivada');
select pg_temp.art(1, 'r8', 53, jsonb_build_object('codigo', '09001972', 'descripcion', 'M', 'familia_id', pg_temp.id('ig2'), 'familia_nombre', 'Iguales ficticias'));
select is((select familia_id from public.articulos where codigo = '09001972'), pg_temp.id('ig2'), '110. con su número y su nombre, como la trae un respaldo, sí se repone');
select pg_temp.imp_cambiar('r9', 54, jsonb_build_array(jsonb_build_object('codigo', '09001970', 'descripcion', 'R', 'grupo_nombre', 'Como sea', 'grupo_id', pg_temp.id('g_y'))));
select is((select grupo_id from public.articulos where codigo = '09001970'), pg_temp.id('g_y'), '111. y lo mismo con el grupo');
select pg_temp.imp_cambiar('r10', 55, '[{"codigo": "09001970", "descripcion": "R", "grupo_id": 0}]');
select ok(pg_temp.v('r10') like '%número interno%' and (select grupo_id from public.articulos where codigo = '09001970') = pg_temp.id('g_y'), '112. un número de grupo que no existe se rechaza sin guardar nada');

select * from finish();
rollback;
