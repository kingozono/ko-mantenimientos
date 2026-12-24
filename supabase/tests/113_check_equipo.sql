-- Check del técnico al terminar un equipo (24/12/2026): por modelo y por versiones, en la misma operación que «Terminado» y por la cola del
-- móvil; cuándo no bloquea; rectificar; permisos. Solo datos ficticios (cliente 9001). Todo con las funciones que usa la app.
begin;
create extension if not exists pgtap with schema extensions;
select plan(62);

insert into auth.users (id) select ('00000000-0000-0000-0000-0000000113a' || n)::uuid from generate_series(1, 5) n;
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000113a1', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000113a2', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000113a3', 'Técnico ficticio A', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000113a4', 'Técnico ficticio B', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000113a5', 'De baja ficticio', 'administracion', false);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '13' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace) select '9001-13-0' || n, c.id, 12, 'CENTRO' from public.centros c, generate_series(1, 4) n where c.numero = '13';
insert into public.equipos (centro_id, modelo, numero_serie) select id, m, s from public.centros,
  (values ('Mural ficticio', 'S1'), ('Mural ficticio', 'S2'), ('Mural ficticio', 'S3'), ('Generador ficticio', 'S4'), ('Mural ficticio', 'S5'), ('Mural ficticio', 'S6'),
          ('Mural ficticio', 'S7'), ('Mural ficticio', 'S8')) x(m, s) where numero = '13';

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.v(p text) returns text language sql security definer as $$ select v from k where n = p $$;
-- Ejecuta como una persona (1 administración, 2 oficina, 3 y 4 técnicos, 5 de baja) y guarda lo que devuelve, o el error.
create function pg_temp.como(p_quien int, p_n text, p_sql text) returns void language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000113a%s","role":"authenticated"}', p_quien), true);
  set local role authenticated;
  begin execute p_sql into r; exception when others then r := sqlerrm; end;
  reset role;
  insert into k values (p_n, r) on conflict (n) do update set v = excluded.v;
end $$;
create function pg_temp.c(n int) returns text language sql as $$ select quote_literal('00000000-0000-0000-0000-000000113' || lpad(n::text, 3, '0')) $$;
create function pg_temp.art(p text) returns bigint language sql security definer as $$ select id from public.articulos where codigo = '9001-' || p $$;
create function pg_temp.mod(p text) returns bigint language sql security definer as $$ select id from public.modelos_equipos where nombre = p $$;
create function pg_temp.eq(p text) returns bigint language sql security definer as $$ select id from public.equipos where numero_serie = p $$;
create function pg_temp.te(p text) returns bigint language sql security definer as $$
  select te.id from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id where te.equipo_id = pg_temp.eq(p) and not te.anulado and t.estado <> 'ANULADO' order by te.id desc limit 1 $$;
create function pg_temp.chk(p text, p_version int default null) returns bigint language sql security definer as $$
  select id from public.modelo_checks where modelo_id = pg_temp.mod(p) and case when p_version is null then baja_en is null else version = p_version end $$;
create function pg_temp.guardar(p_quien int, p_n text, p_c int, p_modelo text, p jsonb) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_modelo_check_guardar(%s, %s, %L)', pg_temp.c(p_c), pg_temp.mod(p_modelo), p)) $$;
create function pg_temp.l(p_art text, p_obl boolean default true) returns jsonb language sql as $$ select jsonb_build_object('articulo_id', pg_temp.art(p_art), 'obligatorio', p_obl) $$;
-- «L:PIEZA! T:PIEZA! M:TAREA» (! obligatoria)
create function pg_temp.ver(p_check bigint) returns text language sql security definer as $$
  select string_agg(replace(a.codigo, '9001-', '') || ':' || l.clase || case when l.obligatorio then '!' else '' end, ' ' order by l.orden)
  from public.modelo_check_lineas l join public.articulos a on a.id = l.articulo_id where l.check_id = p_check $$;
-- Una respuesta de una versión: r('L', 'SI', '{"cantidad": 2}').
create function pg_temp.r(p_check bigint, p_art text, p_resp text, p_mas jsonb default '{}') returns jsonb language sql security definer as $$
  select jsonb_build_object('linea_id', l.id, 'respuesta', p_resp) || p_mas from public.modelo_check_lineas l where l.check_id = p_check and l.articulo_id = pg_temp.art(p_art) $$;
create function pg_temp.args(p_serie text, p_check jsonb) returns jsonb language sql security definer as $$
  select jsonb_build_object('trabajo_equipo_id', pg_temp.te(p_serie), 'fecha', current_date) || case when p_check is null then '{}' else jsonb_build_object('check', p_check) end $$;
create function pg_temp.movil(p_quien int, p_n text, p_c int, p_args jsonb, p_op text default 'trabajo_equipo_terminar') returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_movil_enviar(%s, %L, %L, now() - interval ''1 hour'') ->> ''estado''', pg_temp.c(p_c), p_op, p_args)) $$;
create function pg_temp.sit(p text) returns text language sql security definer as $$ select situacion from public.trabajo_equipos where id = pg_temp.te(p) $$;
-- El check vigente de un equipo: «v1 L:SI×2:DESGASTE T:NO» o el motivo.
create function pg_temp.hecho(p text) returns text language sql security definer as $$
  select coalesce(tc.sin_check, 'v' || c.version || case when tc.ninguna_pieza then ' ninguna' else '' end || case when tc.version_anterior then ' anterior' else '' end
           || coalesce((select string_agg(' ' || replace(a.codigo, '9001-', '') || ':' || r.respuesta || coalesce('×' || r.cantidad || ':' || r.causa, '') || coalesce('(' || r.aviso || ')', ''), '' order by l.orden)
                        from public.trabajo_check_respuestas r join public.modelo_check_lineas l on l.id = r.linea_id join public.articulos a on a.id = l.articulo_id where r.trabajo_check_id = tc.id), ''))
  from public.trabajo_checks tc left join public.modelo_checks c on c.id = tc.check_id where tc.trabajo_equipo_id = pg_temp.te(p) and tc.baja_en is null $$;
create function pg_temp.piezas(p text) returns text language sql security definer as $$
  select string_agg(replace(a.codigo, '9001-', '') || '×' || tp.cantidad || ':' || tp.causa || ':' || tp.cargo, ' ' order by a.codigo)
  from public.trabajo_piezas tp join public.articulos a on a.id = tp.articulo_id where tp.trabajo_equipo_id = pg_temp.te(p) and tp.baja_en is null $$;
create function pg_temp.opc(p_quien int, p_n text, p_serie text, p_col text) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select (to_jsonb(q) ->> %L) from public.fn_trabajo_checks_opciones(array[%s]::bigint[]) q', p_col, pg_temp.te(p_serie))) $$;

select pg_temp.como(1, 'a' || n, format('select public.fn_articulo_guardar(%s, %L)', pg_temp.c(n), jsonb_build_object('codigo', '9001-' || x, 'descripcion', d, 'es_servicio', s)))
  from (values (1, 'L', 'Lámpara ficticia', false), (2, 'T', 'Transformador ficticio', false), (3, 'M', 'Limpieza ficticia', true), (4, 'F', 'Filtro ficticio', false), (5, 'X', 'Pieza de otro modelo', false)) y(n, x, d, s);
select pg_temp.como(1, 'p1', format('select public.fn_modelo_piezas_guardar(%s, %s, %L)', pg_temp.c(10), pg_temp.mod('Mural ficticio'),
  (select jsonb_agg(jsonb_build_object('articulo_id', pg_temp.art(x), 'cantidad', case x when 'L' then 2 else 1 end)) from unnest(array['L', 'T', 'M', 'F']) x)));

-- ===== El check del modelo =====
select is((select count(*)::int from public.modelo_checks), 0, 'no se carga ningún check: los pone administración');
select pg_temp.guardar(2, 'oficina', 20, 'Mural ficticio', jsonb_build_array(pg_temp.l('L')));
select is(pg_temp.v('oficina'), 'Solo administración cambia el check de un modelo', 'la oficina no lo cambia');
select pg_temp.guardar(3, 'tecnico', 21, 'Mural ficticio', jsonb_build_array(pg_temp.l('L')));
select is(pg_temp.v('tecnico'), 'Solo administración cambia el check de un modelo', 'el técnico, tampoco');
select pg_temp.guardar(5, 'baja', 22, 'Mural ficticio', jsonb_build_array(pg_temp.l('L')));
select is(pg_temp.v('baja'), 'Usuario sin perfil activo', 'ni una cuenta de baja');
select pg_temp.guardar(1, 'ajeno', 23, 'Mural ficticio', jsonb_build_array(pg_temp.l('L'), pg_temp.l('X')));
select is(pg_temp.v('ajeno'), 'En el check solo van artículos del modelo. Añádelos antes a sus piezas: 9001-X', 'solo artículos del modelo');
select pg_temp.guardar(1, 'doble', 24, 'Mural ficticio', jsonb_build_array(pg_temp.l('L'), pg_temp.l('L')));
select is(pg_temp.v('doble'), 'Hay un artículo repetido en el check', 'sin repetidos');
select pg_temp.guardar(1, 'v1', 25, 'Mural ficticio', jsonb_build_array(pg_temp.l('L'), pg_temp.l('T'), pg_temp.l('M', false)));
select is(pg_temp.ver(pg_temp.chk('Mural ficticio')), 'L:PIEZA! T:PIEZA! M:TAREA', 'en su orden; la clase sale de si el artículo es un servicio');
select pg_temp.guardar(1, 'v1otra', 25, 'Mural ficticio', jsonb_build_array(pg_temp.l('L'), pg_temp.l('T'), pg_temp.l('M', false)));
select is(pg_temp.v('v1otra'), pg_temp.v('v1'), 'un reintento devuelve lo mismo');
select pg_temp.guardar(1, 'v1clave', 25, 'Mural ficticio', jsonb_build_array(pg_temp.l('L')));
select matches(pg_temp.v('v1clave'), 'ya se usó con otros datos', 'la misma clave con otros datos se rechaza');
select pg_temp.guardar(1, 'igual', 26, 'Mural ficticio', jsonb_build_array(pg_temp.l('L'), pg_temp.l('T'), pg_temp.l('M', false)));
select is((select count(*)::int from public.modelo_checks), 1, 'guardar lo mismo no crea otra versión');
select is((select datos -> 'despues' -> 0 ->> 'descripcion' from public.eventos where tipo = 'modelo_check_guardar' order by id limit 1), 'Lámpara ficticia', 'queda en el historial del modelo');

-- ===== Copiar de otro modelo =====
select pg_temp.como(1, 'copia0', format('select public.fn_modelo_check_copiar(%s, %s, %s)', pg_temp.c(27), pg_temp.mod('Generador ficticio'), pg_temp.chk('Mural ficticio')));
select is(pg_temp.chk('Generador ficticio'), null, 'copiar sin añadir piezas: lo que el modelo no lleva no entra');
select pg_temp.como(2, 'copia2', format('select public.fn_modelo_check_copiar(%s, %s, %s, true)', pg_temp.c(28), pg_temp.mod('Generador ficticio'), pg_temp.chk('Mural ficticio')));
select is(pg_temp.v('copia2'), 'Solo administración cambia el check de un modelo', 'copiar también es solo de administración');
select pg_temp.como(1, 'pg', format('select public.fn_modelo_piezas_guardar(%s, %s, %L)', pg_temp.c(29), pg_temp.mod('Generador ficticio'), jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.art('X')), jsonb_build_object('articulo_id', pg_temp.art('T')))));
select pg_temp.guardar(1, 'g1', 30, 'Generador ficticio', jsonb_build_array(pg_temp.l('X'), pg_temp.l('T', false)));
select pg_temp.como(1, 'copia1', format('select public.fn_modelo_check_copiar(%s, %s, %s, true)', pg_temp.c(31), pg_temp.mod('Generador ficticio'), pg_temp.chk('Mural ficticio')));
select is(pg_temp.ver(pg_temp.chk('Generador ficticio')), 'X:PIEZA! T:PIEZA L:PIEZA! M:TAREA', 'copiar añade al final lo que falta y no cambia lo que había');
select is((select string_agg(a.codigo || mp.cantidad, ' ' order by mp.orden) from public.modelo_piezas mp join public.articulos a on a.id = mp.articulo_id where mp.modelo_id = pg_temp.mod('Generador ficticio') and mp.baja_en is null),
  '9001-X1 9001-T1 9001-L2 9001-M1', 'y, si se pide, también a las piezas del modelo, con su cantidad');
select pg_temp.guardar(1, 'gvacio', 32, 'Generador ficticio', '[]');
select is(pg_temp.chk('Generador ficticio'), null, 'una lista vacía deja el modelo sin check');
select pg_temp.como(1, 'copiavieja', format('select public.fn_modelo_check_copiar(%s, %s, %s, true)', pg_temp.c(33), pg_temp.mod('Mural ficticio'), pg_temp.chk('Generador ficticio', 2)));
select matches(pg_temp.v('copiavieja'), 'ha cambiado', 'no se copia una versión que ya no es la que hay');

-- ===== Trabajos: 01 con S1–S4 (técnico A), 02 un bloque de 3, 03 reparación con S5, 04 con S6–S8 =====
select pg_temp.como(1, 'w1', format('select public.fn_trabajo_abrir(%s, ''9001-13-01'', ''MANTENIMIENTO'', ''IDENTIFICADOS'', null, null, array[%s]::bigint[])', pg_temp.c(40), (select string_agg(pg_temp.eq(s)::text, ',') from unnest(array['S1', 'S2', 'S3', 'S4']) s)));
select pg_temp.como(1, 'w2', format('select public.fn_trabajo_abrir(%s, ''9001-13-02'', ''MANTENIMIENTO'', ''CANTIDAD'', 3)', pg_temp.c(41)));
select pg_temp.como(1, 'w3', format('select public.fn_trabajo_abrir(%s, ''9001-13-03'', ''REPARACION'', ''IDENTIFICADOS'', null, null, array[%s]::bigint[])', pg_temp.c(42), pg_temp.eq('S5')));
select pg_temp.como(1, 'w4', format('select public.fn_trabajo_abrir(%s, ''9001-13-04'', ''MANTENIMIENTO'', ''IDENTIFICADOS'', null, null, array[%s]::bigint[])', pg_temp.c(43), (select string_agg(pg_temp.eq(s)::text, ',') from unnest(array['S6', 'S7', 'S8']) s)));
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000113a3', donde_se_hace = 'CENTRO';   -- asignación: no es lo que se prueba

-- ===== Lo que ve el técnico =====
select pg_temp.opc(3, 'o1', 'S1', 'lineas');
select is((select string_agg((x ->> 'descripcion') || ':' || (x ->> 'clase') || ':' || (x ->> 'obligatorio') || ':' || (x ->> 'habitual') || ':' || coalesce(x ->> 'anotada', '-'), ' · ') from jsonb_array_elements(pg_temp.v('o1')::jsonb) x),
  'Lámpara ficticia:PIEZA:true:2:- · Transformador ficticio:PIEZA:true:1:- · Limpieza ficticia:TAREA:false:1:-', 'el check con la cantidad habitual de cada pieza');
select ok(pg_temp.v('o1') !~* 'precio|pvp|cargo|cubierta', 'sin precios ni cargos');
select pg_temp.opc(3, 'o4', 'S4', 'sin_check'); select is(pg_temp.v('o4'), 'MODELO_SIN_CHECK', 'un modelo sin check lo dice');
select pg_temp.opc(3, 'o5', 'S5', 'sin_check'); select is(pg_temp.v('o5'), 'NO_APLICA', 'en una reparación no sale');
select pg_temp.opc(4, 'ob', 'S1', 'lineas'); select is(pg_temp.v('ob'), null, 'el equipo de un trabajo ajeno no sale');

-- ===== Terminar con el check, por la cola =====
select pg_temp.como(3, 'causas', format('select array_to_string(causas, ''+'') from public.fn_trabajo_checks_opciones(array[%s]::bigint[])', pg_temp.te('S1')));
select is(pg_temp.v('causas'), 'DESGASTE+CAIDA+TRANSPORTE+MAL_USO', 'el check ofrece las mismas causas que las piezas cambiadas; desgaste, la primera');
select pg_temp.movil(3, 'falta', 50, pg_temp.args('S1', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas', jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'SI')))));
select is(pg_temp.v('falta'), 'Falta contestar en el check: Transformador ficticio', 'si falta algo obligatorio, dice qué');
select is(pg_temp.sit('S1') || coalesce(pg_temp.piezas('S1'), ' sin piezas') || (select count(*) from public.trabajo_checks), 'EN_CLIENTE sin piezas0', 'y no entra nada: ni terminado, ni piezas, ni check');
select pg_temp.movil(3, 'nada', 51, pg_temp.args('S1', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'NO'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'NO')))));
select matches(pg_temp.v('nada'), 'No he cambiado ninguna pieza', 'sin piezas, «ninguna» se dice expresamente');
select pg_temp.movil(3, 'contra', 52, pg_temp.args('S1', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'ninguna', true, 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'SI'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'NO')))));
select matches(pg_temp.v('contra'), 'hay piezas marcadas', '«ninguna» no vale con piezas marcadas');
-- La pieza falla a mitad (transporte sin decir quién): no queda nada de lo anterior.
select pg_temp.movil(3, 'mitad', 53, pg_temp.args('S1', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'SI', '{"cantidad": 2}'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'SI', '{"causa": "TRANSPORTE"}')))));
select is(pg_temp.sit('S1') || coalesce(pg_temp.piezas('S1'), '-') || (select count(*) from public.trabajo_checks), 'EN_CLIENTE-0', 'un fallo en la segunda pieza deshace la primera y el terminado');

create temp table envio as select pg_temp.args('S1', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'SI', '{"cantidad": 1, "causa": "CAIDA"}'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'NO'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'M', 'SI')))) a;
select pg_temp.movil(3, 's1', 54, (select a from envio));
select is(pg_temp.v('s1') || ' ' || pg_temp.sit('S1') || ' ' || pg_temp.hecho('S1'), 'APLICADA TERMINADO v1 L:SI×1:CAIDA T:NO M:SI', 'terminado con su check y su versión');
select is(pg_temp.piezas('S1'), 'L×1:CAIDA:POR_REVISAR', 'la pieza sigue la regla de cargos de las coberturas (plan sin cobertura: la revisa la oficina)');
select ok((select tc.hecho_por = '00000000-0000-0000-0000-0000000113a3' and tc.registrado_en - tc.hecho_en between interval '59 min' and interval '61 min' and tc.clave_operacion::text = trim(both '''' from pg_temp.c(54))
           from public.trabajo_checks tc), 'quién, cuándo lo hizo y cuándo llegó');
select pg_temp.movil(3, 's1otra', 54, (select a from envio));
select is(pg_temp.v('s1otra') || (select count(*) from public.trabajo_checks) || (select count(*) from public.trabajo_piezas), 'APLICADA11', 'un reintento no repite nada');
select pg_temp.movil(3, 's1mal', 54, pg_temp.args('S1', '{"sin_check": "SIN_LEER"}'));
select matches(pg_temp.v('s1mal'), 'ya se usó con otros datos', 'la misma clave con otro check se rechaza');

-- Repetido y con «ninguna».
select pg_temp.movil(3, 's2', 55, pg_temp.args('S2', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'ninguna', true, 'repetido', true, 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'NO'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'NO')))));
select is(pg_temp.hecho('S2') || (select repetido from public.trabajo_checks where trabajo_equipo_id = pg_temp.te('S2')), 'v1 ninguna L:NO T:NOtrue', '«ninguna» expresamente; la no obligatoria puede quedar sin contestar');

-- Lo ya anotado con «Piezas cambiadas»: igual se conserva; distinto se corrige; si el técnico la quita, se quita.
select pg_temp.movil(3, 'pm', 56, jsonb_build_object('trabajo_equipo_id', pg_temp.te('S3'), 'articulo_id', pg_temp.art('L'), 'cantidad', 2, 'causa', 'DESGASTE'), 'trabajo_pieza_marcar');
select pg_temp.movil(3, 'pm', 57, jsonb_build_object('trabajo_equipo_id', pg_temp.te('S3'), 'articulo_id', pg_temp.art('T'), 'cantidad', 1, 'causa', 'DESGASTE'), 'trabajo_pieza_marcar');
select pg_temp.movil(3, 'pm', 58, jsonb_build_object('trabajo_equipo_id', pg_temp.te('S3'), 'articulo_id', pg_temp.art('F'), 'cantidad', 1, 'causa', 'DESGASTE'), 'trabajo_pieza_marcar');
select pg_temp.opc(3, 'o3', 'S3', 'lineas'); select pg_temp.opc(3, 'o3b', 'S3', 'otras');
select is((pg_temp.v('o3')::jsonb -> 0 -> 'anotada' ->> 'cantidad') || (pg_temp.v('o3b')::jsonb -> 0 ->> 'descripcion'), '2Filtro ficticio', 'lo ya anotado sale puesto, y aparte lo que no está en el check');
select pg_temp.movil(3, 's3', 59, pg_temp.args('S3', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'SI', '{"cantidad": 1, "causa": "DESGASTE"}'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'NO', '{"quitar": true}')))));
select is(pg_temp.v('s3') || ' ' || pg_temp.hecho('S3') || ' | ' || pg_temp.piezas('S3'), 'APLICADA v1 L:SI×1:DESGASTE T:NO | F×1:DESGASTE:POR_REVISAR L×1:DESGASTE:POR_REVISAR', 'cambia la cantidad, quita la que ya no y no toca la de fuera del check');

-- El técnico no lee la tabla de artículos (precios), pero sí el nombre de lo que anotó aparte (R-110).
select pg_temp.como(3, 'otras_t', $$ select (otras -> 0 ->> 'descripcion') || (select count(*) from public.articulos) from public.v_trabajo_checks where numero_serie = 'S3' and baja_en is null $$);
select is(pg_temp.v('otras_t'), 'Filtro ficticio0', 'el técnico ve en el check hecho las piezas anotadas aparte, sin poder leer los artículos');

-- ===== Sin check: no bloquea y queda dicho =====
select pg_temp.movil(3, 's4', 60, pg_temp.args('S4', null));
select is(pg_temp.v('s4') || pg_temp.hecho('S4'), 'APLICADAMODELO_SIN_CHECK', 'modelo sin check: se termina como siempre');
select pg_temp.movil(3, 'b1', 61, (select jsonb_build_object('trabajo_equipo_id', te.id, 'fecha', current_date, 'cantidad', 2) from public.trabajo_equipos te where te.trabajo_id = pg_temp.v('w2')::bigint));
select pg_temp.movil(3, 'b2', 62, (select jsonb_build_object('trabajo_equipo_id', te.id, 'fecha', current_date) from public.trabajo_equipos te where te.trabajo_id = pg_temp.v('w2')::bigint and te.situacion = 'EN_CLIENTE'));
select is((select string_agg(sin_check, ' ' order by id) from public.trabajo_checks where trabajo_id = pg_temp.v('w2')::bigint), 'BLOQUE SIN_IDENTIFICAR', 'un bloque, entero o en parte, y uno sin identificar');
select pg_temp.movil(3, 's5', 63, pg_temp.args('S5', null));
select is(pg_temp.v('s5') || (select count(*) from public.trabajo_checks where trabajo_id = pg_temp.v('w3')::bigint), 'APLICADA0', 'en una reparación no se anota nada del check');
select pg_temp.movil(3, 's6', 64, pg_temp.args('S6', null));
select is(pg_temp.v('s6') || pg_temp.hecho('S6'), 'APLICADAAPP_ANTERIOR', 'un móvil anterior no manda el check: no se rechaza y se ve');
select pg_temp.como(2, 'vista', $$ select string_agg(sin_check || ':' || coalesce(numero_serie, 'x' || cantidad), ' ' order by trabajo_check_id) from public.v_trabajo_checks where sin_check is not null $$);
select is(pg_temp.v('vista'), 'MODELO_SIN_CHECK:S4 BLOQUE:x2 SIN_IDENTIFICAR:x1 APP_ANTERIOR:S6', 'la oficina ve los terminados sin check y por qué');
-- Identificar después uno del bloque: conserva el motivo.
select pg_temp.como(3, 'ident', format('select public.fn_trabajo_identificar(%s, %s, ''Mural ficticio'', ''S9'', null, ''OFICINA'', null, null, (select min(id) from public.trabajo_equipos where trabajo_id = %s and cantidad = 2))', pg_temp.c(65), pg_temp.v('w2'), pg_temp.v('w2')));
select pg_temp.como(2, 'vista2', $$ select sin_check from public.v_trabajo_checks where numero_serie = 'S9' $$);
select is(pg_temp.v('vista2'), 'BLOQUE', 'identificado después de terminarse: sigue diciendo por qué no tiene check');

-- ===== Sin conexión, con un check que ya ha cambiado (y una pieza que ya no está en el modelo) =====
create temp table viejo as select pg_temp.args('S7', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas',
  jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'NO'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'T', 'SI', '{"cantidad": 1, "causa": "DESGASTE"}')))) a;
select pg_temp.guardar(1, 'v2', 70, 'Mural ficticio', jsonb_build_array(pg_temp.l('F'), pg_temp.l('L', false)));
select pg_temp.como(1, 'p2', format('select public.fn_modelo_piezas_guardar(%s, %s, %L)', pg_temp.c(71), pg_temp.mod('Mural ficticio'),
  (select jsonb_agg(jsonb_build_object('articulo_id', pg_temp.art(x), 'cantidad', 1)) from unnest(array['L', 'M', 'F']) x)));
select pg_temp.movil(3, 's7', 72, (select a from viejo));
select is(pg_temp.v('s7') || ' ' || pg_temp.hecho('S7') || ' | ' || pg_temp.piezas('S7'), 'APLICADA v1 anterior L:NO T:SI×1:DESGASTE | T×1:DESGASTE:POR_REVISAR', 'vale la versión que vio el técnico, también la pieza que ya no está en el modelo');
select is(pg_temp.hecho('S1'), 'v1 L:SI×1:CAIDA T:NO M:SI', 'cambiar el check no altera lo ya registrado');
select pg_temp.como(3, 'fuera', format('select public.fn_trabajo_pieza_marcar(%s, %s, %s)', pg_temp.c(73), pg_temp.te('S8'), pg_temp.art('T')));
select matches(pg_temp.v('fuera'), 'no está en el escandallo', 'fuera del check, una pieza que no es del modelo se sigue rechazando');

-- ===== Rectificar =====
select pg_temp.movil(3, 'rec', 74, jsonb_build_object('tabla', 'trabajo_equipos', 'registro_id', pg_temp.te('S1'), 'motivo', 'Me equivoqué (ficticio)', 'situacion', 'EN_CLIENTE'), 'rectificar');
select is(pg_temp.sit('S1') || coalesce(pg_temp.hecho('S1'), ' sin check vigente') || (select count(*) from public.trabajo_checks where equipo_id = pg_temp.eq('S1') and baja_en is not null and rectificacion_id is not null), 'EN_CLIENTE sin check vigente1', 'el check anterior se conserva');
select pg_temp.opc(3, 'o1r', 'S1', 'anterior');
select is((select string_agg((x ->> 'respuesta') || coalesce(x ->> 'cantidad', ''), ' ' order by (x ->> 'articulo_id')::bigint) from jsonb_array_elements(pg_temp.v('o1r')::jsonb) x), 'SI1 NO SI', 'y al volver a terminar se enseña lo que se contestó');
select pg_temp.movil(3, 's1b', 75, pg_temp.args('S1', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas', jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'F', 'SI'), pg_temp.r(pg_temp.chk('Mural ficticio'), 'L', 'NO', '{"quitar": true}')))));
select is(pg_temp.hecho('S1') || ' | ' || pg_temp.piezas('S1'), 'v2 F:SI×1:DESGASTE L:NO | F×1:DESGASTE:POR_REVISAR', 'el nuevo, con la versión de ahora');
select pg_temp.como(2, 'vista3', $$ select string_agg(version || case when baja_en is null then '' else ' anterior' end, ', ' order by trabajo_check_id) from public.v_trabajo_checks where numero_serie = 'S1' $$);
select is(pg_temp.v('vista3'), '1 anterior, 2', 'la oficina ve los dos');

-- ===== El cargo que la oficina ya revisó no se toca =====
select pg_temp.como(3, 'pr', format('select public.fn_trabajo_pieza_marcar(%s, %s, %s, 1)', pg_temp.c(76), pg_temp.te('S8'), pg_temp.art('F')));
select pg_temp.como(2, 'rv', format('select public.fn_trabajo_pieza_revisar(%s, %s, ''NO_SE_COBRA'', ''Ficticio'')', pg_temp.c(77), pg_temp.v('pr')));
select pg_temp.movil(3, 's8', 78, pg_temp.args('S8', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'respuestas', jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'F', 'SI', '{"cantidad": 3}')))));
select is(pg_temp.v('s8') || ' ' || pg_temp.hecho('S8') || ' | ' || pg_temp.piezas('S8'), 'APLICADA v2 F:SI×3:DESGASTE(CARGO_REVISADO) | F×1:DESGASTE:POR_REVISAR', 'se termina, queda lo que dijo el técnico y avisado, y el cargo revisado no cambia');

-- ===== Conflicto: la oficina rectificó la fila mientras el móvil estaba sin conexión =====
select pg_temp.como(1, 'w5', format('select public.fn_trabajo_abrir(%s, ''9001-13-03'', ''MANTENIMIENTO'', ''IDENTIFICADOS'', null, null, array[%s]::bigint[])', pg_temp.c(80), pg_temp.eq('S9')));
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000113a3' where id = pg_temp.v('w5')::bigint;
create temp table tarde as select pg_temp.args('S9', jsonb_build_object('check_id', pg_temp.chk('Mural ficticio'), 'ninguna', true, 'respuestas', jsonb_build_array(pg_temp.r(pg_temp.chk('Mural ficticio'), 'F', 'NO')))) a;
select pg_temp.como(2, 'rof', format('select public.fn_rectificar(%s, ''trabajo_equipos'', %s, ''Lo corrige la oficina (ficticio)'', ''EN_CLIENTE'')', pg_temp.c(83), pg_temp.te('S9')));
select pg_temp.movil(3, 's9', 81, (select a from tarde));
select is(pg_temp.v('s9'), 'CONFLICTO', 'rectificado mientras tanto, queda en conflicto, con su check dentro');
select pg_temp.como(1, 'res', format('select public.fn_conflicto_resolver(%s, (select max(id) from public.conflictos), ''APLICAR'', ''Vale (ficticio)'')', pg_temp.c(82)));
select is((select tc.ninguna_pieza || ' ' || right(tc.hecho_por::text, 2) from public.trabajo_checks tc where tc.trabajo_id = pg_temp.v('w5')::bigint), 'true a3', 'al aplicarlo la oficina, el check entra a nombre del técnico que lo hizo');

-- ===== Permisos =====
select pg_temp.movil(4, 'otro', 90, pg_temp.args('S4', null)); select matches(pg_temp.v('otro'), 'no es tuyo', 'otro técnico no termina un equipo ajeno');
select pg_temp.como(4, 'l1', 'select count(*) from public.trabajo_checks'); select is(pg_temp.v('l1'), '0', 'ni ve sus checks');
select pg_temp.como(4, 'l2', 'select count(*) from public.trabajo_check_respuestas'); select is(pg_temp.v('l2'), '0', 'ni las respuestas');
select pg_temp.como(4, 'l3', 'select count(*) from public.v_trabajo_checks'); select is(pg_temp.v('l3'), '0', 'ni por la vista');
select pg_temp.como(3, 'l4', 'select count(*) > 0 from public.trabajo_checks'); select is(pg_temp.v('l4'), 'true', 'el suyo, sí');
select pg_temp.como(5, 'l5', 'select count(*) from public.modelo_checks'); select is(pg_temp.v('l5'), '0', 'una cuenta de baja no lee ni el check del modelo');
select pg_temp.como(3, 'e' || n, x) from (values (1, 'insert into public.trabajo_checks (trabajo_id) values (1) returning id'), (2, 'update public.trabajo_check_respuestas set respuesta = ''NO'' returning id'),
  (3, 'delete from public.modelo_checks returning id'), (4, 'update public.modelo_check_lineas set obligatorio = false returning id')) y(n, x);
select is((select count(*)::int from k where n in ('e1', 'e2', 'e3', 'e4') and v like 'permission denied%'), 4, 'nadie escribe directamente en las tablas');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'fn%check%' and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])), 0, 'funciones con security definer y search_path vacío');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'fn_trabajo_equipo_terminar'), 1, 'una sola versión de fn_trabajo_equipo_terminar');

select * from finish();
rollback;
