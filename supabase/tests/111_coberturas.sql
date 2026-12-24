-- Coberturas con parámetros (24/12/2026): qué cubre cada una por familias, exclusiones por causa, excepciones por modelo, causa de la
-- pieza cambiada (también por la cola del móvil) y viajes incluidos. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(83);

insert into auth.users (id) select ('00000000-0000-0000-0000-0000000111a' || n)::uuid from generate_series(1, 5) n;
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000111a1', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000111a2', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000111a3', 'Técnico ficticio A', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000111a4', 'Técnico ficticio B', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000111a5', 'De baja ficticio', 'administracion', false);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '11' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace) select x.id, c.id, 12, x.donde from public.centros c,
  (values ('9001-11-01', 'TALLER'), ('9001-11-02', 'CENTRO'), ('9001-11-03', 'TALLER')) x(id, donde) where c.numero = '11';
insert into public.equipos (centro_id, modelo, numero_serie) select id, m, m || '-1' from public.centros, (values ('Mural ficticio'), ('Generador ficticio')) x(m) where numero = '11';

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.v(p text) returns text language sql security definer as $$ select v from k where n = p $$;
-- Ejecuta como una persona (1 administración, 2 oficina, 3 y 4 técnicos, 5 de baja) y guarda lo que devuelve, o el error.
create function pg_temp.como(p_quien int, p_n text, p_sql text) returns void language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000111a%s","role":"authenticated"}', p_quien), true);
  set local role authenticated;
  begin execute p_sql into r; exception when others then r := sqlerrm; end;
  reset role;
  insert into k values (p_n, r) on conflict (n) do update set v = excluded.v;
end $$;
create function pg_temp.c(n int) returns text language sql as $$ select quote_literal('00000000-0000-0000-0000-000000111' || lpad(n::text, 3, '0')) $$;
create function pg_temp.fam(p text) returns bigint language sql security definer as $$ select id from public.familias_articulos where nombre = p $$;
create function pg_temp.art(p text) returns bigint language sql security definer as $$ select id from public.articulos where codigo = p $$;
create function pg_temp.mod(p text) returns bigint language sql security definer as $$ select id from public.modelos_equipos where nombre = p $$;
create function pg_temp.cob(p_quien int, p_n text, p_c int, p jsonb) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_cobertura_guardar(%s, %L)', pg_temp.c(p_c), p)) $$;
create function pg_temp.piezas(p_quien int, p_n text, p_c int, p_modelo text, p jsonb) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_modelo_piezas_guardar(%s, %s, %L)', pg_temp.c(p_c), pg_temp.mod(p_modelo), p)) $$;
-- «A:si*» cubierta a mano, «B:no» por la regla; entre paréntesis, las causas que quedan fuera (menos el mal uso, que lo está en todas).
create function pg_temp.cubre(p_modelo text, p_cob text) returns text language sql security definer as $$
  select string_agg(replace(a.codigo, '9001-', '') || ':' || case when q.cubre then 'si' else 'no' end || case when q.excepcion is not null then '*' else '' end
                    || coalesce('(' || nullif(array_to_string(array_remove(q.causas_fuera, 'MAL_USO'), '+'), '') || ')', ''), ' ' order by a.codigo)
  from public.fn_coberturas_calculo(pg_temp.mod(p_modelo)) q join public.articulos a on a.id = q.articulo_id where q.cobertura = p_cob $$;
create function pg_temp.copia(p_modelo text) returns text language sql security definer as $$
  select string_agg(replace(a.codigo, '9001-', '') || ':' || mp.cubre_total::int || mp.cubre_select::int, ' ' order by a.codigo)
  from public.modelo_piezas mp join public.articulos a on a.id = mp.articulo_id where mp.modelo_id = pg_temp.mod(p_modelo) and mp.baja_en is null $$;
create function pg_temp.pieza(p text) returns text language sql security definer as $$
  select coalesce(tp.cubierta::text, 'no se sabe') || ' ' || tp.cargo || ' ' || tp.causa || coalesce(' ' || tp.transporte_por, '')
  from public.trabajo_piezas tp where tp.articulo_id = pg_temp.art(p) order by tp.id desc limit 1 $$;

-- ===== Carga inicial =====
select is((select string_agg(codigo || '|' || nombre || '|' || alcance || '|' || coalesce(viajes_ida::text, '-') || '|' || coalesce(viajes_vuelta::text, '-') || '|' || cubre_mal_uso, ' · ' order by orden)
           from public.coberturas), 'TOTAL|Cobertura TOTAL|TODAS|-|-|false · SELECT|Cobertura BÁSICA|FAMILIAS|1|1|false',
  '1. la TOTAL cubre todo, sin límite de viajes; la BÁSICA (código SELECT), por familias, con 1 de ida y 1 de vuelta; ninguna incluye el mal uso');
select is((select count(*)::int from public.coberturas_familias) + (select count(*)::int from public.coberturas_exclusiones), 0, '2. no se carga ninguna familia: las pone administración');

select pg_temp.como(1, 'f' || n, format('select public.fn_familia_articulos_guardar(%s, %L)', pg_temp.c(n), jsonb_build_object('nombre', f)))
  from (values (1, 'Filtros'), (2, 'Lámparas'), (3, 'Carcasas'), (4, 'Murales ambiente'), (5, 'Otras')) x(n, f);
select pg_temp.como(1, 'f6', format('select public.fn_familia_articulos_guardar(%s, %L)', pg_temp.c(6), jsonb_build_object('nombre', 'Filtros finos', 'familia_padre_id', pg_temp.fam('Filtros'))));
select pg_temp.como(1, 'a' || n, format('select public.fn_articulo_guardar(%s, %L)', pg_temp.c(10 + n),
    jsonb_build_object('codigo', '9001-' || c, 'descripcion', d, 'pvp_centimos', 1000 * n) || case when f is null then '{}' else jsonb_build_object('familia_id', pg_temp.fam(f)) end))
  from (values (1, 'FIL', 'Filtro fino ficticio', 'Filtros finos'), (2, 'LAM', 'Lámpara ficticia', 'Lámparas'), (3, 'CAR', 'Carcasa ficticia', 'Carcasas'),
               (4, 'SIN', 'Pieza sin familia ficticia', null), (5, 'PLA', 'Placa ficticia', 'Otras')) x(n, c, d, f);

-- ===== Permisos =====
select pg_temp.cob(2, 'ofi', 20, '{"codigo": "SELECT", "viajes_ida": 3}');
select is(pg_temp.v('ofi'), 'Solo administración crea o cambia coberturas', '3. la oficina no cambia una cobertura');
select pg_temp.cob(3, 'tec', 21, '{"nombre": "Del técnico"}');
select is(pg_temp.v('tec'), 'Solo administración crea o cambia coberturas', '4. el técnico tampoco');
select pg_temp.como(2, 'ofi_autor', format('select public.fn_cobertura_guardar(%s, %L, %L)', pg_temp.c(22), '{"codigo": "SELECT", "orden": 9}', '00000000-0000-0000-0000-0000000111a1'));
select is(pg_temp.v('ofi_autor'), 'Solo administración crea o cambia coberturas', '5. ni haciéndose pasar por administración');
select pg_temp.como(2, 'ofi_dir', 'with x as (update public.coberturas set viajes_ida = 9 returning 1) select count(*) from x');
select matches(pg_temp.v('ofi_dir'), 'permission denied', '6. no se escribe directamente en la tabla');
select pg_temp.como(2, 'ofi_lee', 'select count(*) from public.v_coberturas');
select is(pg_temp.v('ofi_lee'), '2', '7. la oficina las lee');
select pg_temp.como(5, 'baja', 'select public.fn_cobertura_guardar(gen_random_uuid(), ''{"codigo": "SELECT", "orden": 9}'')');
select is(pg_temp.v('baja'), 'Usuario sin perfil activo', '8. alguien de baja no puede');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('fn_cobertura_guardar', 'fn_modelo_familia_guardar', 'fn_modelo_coberturas', 'fn_trabajo_pieza_marcar', 'fn_trabajo_piezas_opciones', 'fn_viaje_revisar', 'fn_coberturas_calculo')
             and (has_function_privilege('anon', p.oid, 'execute') or not coalesce(p.proconfig, '{}') @> array['search_path=""'])), 0, '9. nada para anon y todas con search_path vacío');
select is((select count(*)::int from unnest(array['coberturas_familias', 'coberturas_exclusiones', 'modelo_piezas_excepciones', 'trabajo_viajes_revisiones', 'v_coberturas', 'v_viajes_trabajo']) t
           where has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'insert')), 0, '10. tablas y vistas: anon no lee y nadie escribe directamente');

-- ===== La regla =====
select pg_temp.cob(1, 'bas', 30, jsonb_build_object('codigo', 'SELECT', 'familias', jsonb_build_array(
  jsonb_build_object('familia_id', pg_temp.fam('Filtros')), jsonb_build_object('familia_id', pg_temp.fam('Lámparas'), 'modelo_familia_id', pg_temp.fam('Murales ambiente')))));
select is(pg_temp.v('bas'), 'SELECT', '11. administración pone las familias de la BÁSICA, con lámparas solo en los murales');
select pg_temp.cob(1, 'tot', 31, jsonb_build_object('codigo', 'TOTAL', 'exclusiones', jsonb_build_array(
  jsonb_build_object('familia_id', pg_temp.fam('Carcasas'), 'causa', 'CAIDA'), jsonb_build_object('familia_id', pg_temp.fam('Carcasas'), 'causa', 'TRANSPORTE'))));
select pg_temp.como(2, 'mf_ofi', format('select public.fn_modelo_familia_guardar(%s, %s, %s)', pg_temp.c(32), pg_temp.mod('Mural ficticio'), pg_temp.fam('Murales ambiente')));
select is(pg_temp.v('mf_ofi'), 'Solo administración cambia la familia de un modelo', '12. la familia del modelo la pone administración');
select pg_temp.como(1, 'mf', format('select public.fn_modelo_familia_guardar(%s, %s, %s)', pg_temp.c(33), pg_temp.mod('Mural ficticio'), pg_temp.fam('Murales ambiente')));
-- La oficina pone las piezas (sin tocar coberturas).
select pg_temp.piezas(2, 'p_' || m, 33 + n, m, (select jsonb_agg(jsonb_build_object('articulo_id', id) order by codigo) from public.articulos where codigo like '9001-%'))
  from (values (1, 'Mural ficticio'), (2, 'Generador ficticio')) x(n, m);
select is(pg_temp.v('p_Mural ficticio'), pg_temp.mod('Mural ficticio')::text, '13. la oficina pone las piezas del modelo');
select is(pg_temp.cubre('Mural ficticio', 'SELECT'), 'CAR:no FIL:si LAM:si PLA:no SIN:no', '14. BÁSICA en un mural: filtros (también los que cuelgan de esa familia) y lámparas');
select is(pg_temp.cubre('Generador ficticio', 'SELECT'), 'CAR:no FIL:si LAM:no PLA:no SIN:no', '15. en otro modelo, las lámparas no');
select is(pg_temp.cubre('Generador ficticio', 'TOTAL'), 'CAR:si(CAIDA+TRANSPORTE) FIL:si LAM:si PLA:si SIN:si', '16. TOTAL: todo, menos la carcasa por caída o rotura en el transporte');
select is(pg_temp.copia('Mural ficticio'), 'CAR:10 FIL:11 LAM:11 PLA:10 SIN:10', '17. la copia que lee la app anterior dice lo mismo');

-- ===== Excepciones y la app anterior =====
create function pg_temp.lista(p_modelo text, p_cambio jsonb default '{}') returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('articulo_id', mp.articulo_id, 'cantidad', mp.cantidad) || coalesce(p_cambio -> a.codigo, '{}') order by mp.orden)
  from public.modelo_piezas mp join public.articulos a on a.id = mp.articulo_id where mp.modelo_id = pg_temp.mod(p_modelo) and mp.baja_en is null $$;
create function pg_temp.lista_vieja(p_modelo text, p_cambio jsonb default '{}') returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('articulo_id', mp.articulo_id, 'cantidad', mp.cantidad, 'cubre_total', mp.cubre_total, 'cubre_select', mp.cubre_select) || coalesce(p_cambio -> a.codigo, '{}') order by mp.orden)
  from public.modelo_piezas mp join public.articulos a on a.id = mp.articulo_id where mp.modelo_id = pg_temp.mod(p_modelo) and mp.baja_en is null $$;
select pg_temp.piezas(2, 'e_ofi', 40, 'Mural ficticio', pg_temp.lista('Mural ficticio', '{"9001-PLA": {"excepciones": {"SELECT": true}}}'));
select is(pg_temp.v('e_ofi'), 'Solo administración cambia qué cubre cada cobertura en un modelo', '18. la oficina no pone excepciones');
select pg_temp.piezas(1, 'e_adm', 41, 'Mural ficticio', pg_temp.lista('Mural ficticio', '{"9001-PLA": {"excepciones": {"SELECT": true}}, "9001-FIL": {"excepciones": {"SELECT": true}}}'));
select is(pg_temp.cubre('Mural ficticio', 'SELECT'), 'CAR:no FIL:si* LAM:si PLA:si* SIN:no', '19. administración sí; se distingue lo puesto a mano, aunque coincida con la regla');
select pg_temp.piezas(2, 'v_igual', 42, 'Mural ficticio', pg_temp.lista_vieja('Mural ficticio', '{"9001-LAM": {"cantidad": 2}}'));
select is(pg_temp.v('v_igual') || ' ' || pg_temp.cubre('Mural ficticio', 'SELECT'), pg_temp.mod('Mural ficticio') || ' CAR:no FIL:si* LAM:si PLA:si* SIN:no',
  '20. la app anterior guarda la lista (otra cantidad) y no convierte en excepción lo heredado');
select pg_temp.piezas(2, 'v_ofi', 43, 'Mural ficticio', pg_temp.lista_vieja('Mural ficticio', '{"9001-CAR": {"cubre_select": true}}'));
select is(pg_temp.v('v_ofi'), 'Solo administración cambia qué cubre cada cobertura en un modelo', '21. ni la oficina cambia coberturas desde la app anterior');
select pg_temp.piezas(1, 'v_adm', 44, 'Mural ficticio', pg_temp.lista_vieja('Mural ficticio', '{"9001-CAR": {"cubre_select": true}, "9001-PLA": {"cubre_select": false}}'));
select is(pg_temp.cubre('Mural ficticio', 'SELECT'), 'CAR:si* FIL:si* LAM:si PLA:no SIN:no', '22. administración, con la app anterior: lo distinto de la regla queda a mano y lo que vuelve a coincidir la hereda');
select pg_temp.piezas(1, 'e_quita', 45, 'Mural ficticio', pg_temp.lista('Mural ficticio', '{"9001-CAR": {"excepciones": {}}, "9001-FIL": {"excepciones": {}}}'));
select is(pg_temp.cubre('Mural ficticio', 'SELECT'), 'CAR:no FIL:si LAM:si PLA:no SIN:no', '23. quitar la excepción devuelve la pieza a la regla');
select is((select count(*)::int from public.modelo_piezas_excepciones where baja_en is not null), 3, '24. nada se borra: las excepciones quitadas quedan de baja');
select pg_temp.piezas(1, 'e_mal', 46, 'Mural ficticio', pg_temp.lista('Mural ficticio', '{"9001-CAR": {"excepciones": {"NOHAY": true}}}'));
select is(pg_temp.v('e_mal'), 'Alguna excepción no dice sí o no, o es de una cobertura que no existe', '25. una cobertura que no existe se rechaza');

-- ===== Revisado, y cuándo deja de estarlo =====
create function pg_temp.revisar(p_n int, p_modelo text) returns void language sql as $$
  select pg_temp.como(2, 'rev' || p_n, format('select public.fn_modelo_cobertura_definida(%s, %s, true)', pg_temp.c(p_n), pg_temp.mod(p_modelo))) $$;
create function pg_temp.revisados() returns text language sql security definer as $$
  select coalesce(string_agg(nombre, ', ' order by nombre), 'ninguno') from public.modelos_equipos where public.fn_modelo_cobertura_vigente(id) and cobertura_definida_en is not null $$;
select pg_temp.revisar(50, 'Mural ficticio'); select pg_temp.revisar(51, 'Generador ficticio');
select is(pg_temp.revisados(), 'Generador ficticio, Mural ficticio', '26. la oficina declara revisados los dos modelos');
select pg_temp.cob(1, 'nom', 52, '{"codigo": "SELECT", "explicacion": "Filtros y poco más (ficticio)", "viajes_vuelta": 2}');
select is(pg_temp.revisados(), 'Generador ficticio, Mural ficticio', '27. cambiar la explicación o los viajes no toca la revisión');
select pg_temp.como(1, 'art_fam', format('select public.fn_articulo_guardar(%s, %L)', pg_temp.c(53),
  jsonb_build_object('codigo', '9001-PLA', 'descripcion', 'Placa ficticia', 'familia_id', pg_temp.fam('Lámparas'))));
select is(pg_temp.revisados() || ' · ' || pg_temp.copia('Mural ficticio'), 'Generador ficticio · CAR:10 FIL:11 LAM:11 PLA:11 SIN:10',
  '28. si un artículo cambia de familia y cambia lo cubierto, ese modelo deja de estar revisado y la copia se pone al día; el otro, no');
select is((select count(*)::int from public.eventos where tipo = 'modelo_cobertura_caducada'), 1, '29. y queda anotado');
select pg_temp.revisar(54, 'Mural ficticio');
select pg_temp.como(1, 'fam_mueve', format('select public.fn_familia_articulos_guardar(%s, %L)', pg_temp.c(55), jsonb_build_object('id', pg_temp.fam('Filtros finos'), 'familia_padre_id', null)));
select is(pg_temp.revisados(), 'ninguno', '30. lo mismo si una familia deja de colgar de otra');
select pg_temp.como(1, 'fam_vuelve', format('select public.fn_familia_articulos_guardar(%s, %L)', pg_temp.c(56), jsonb_build_object('id', pg_temp.fam('Filtros finos'), 'familia_padre_id', pg_temp.fam('Filtros'))));
select pg_temp.revisar(57, 'Mural ficticio'); select pg_temp.revisar(58, 'Generador ficticio');

-- ===== La causa decide el cargo =====
select pg_temp.como(1, 'pc' || right(p, 1), format('select public.fn_plan_cobertura(%s, %L, %L)', pg_temp.c(60 + right(p, 1)::int), p, c))
  from (values ('9001-11-01', 'TOTAL'), ('9001-11-02', 'SELECT'), ('9001-11-03', 'SELECT')) x(p, c);
select pg_temp.como(1, 'w' || right(p, 1), format('select public.fn_trabajo_abrir(%s, %L, ''MANTENIMIENTO'', ''IDENTIFICADOS'', null, null, array[%s]::bigint[])', pg_temp.c(64 + right(p, 1)::int), p, e.id))
  from (values ('9001-11-01', 'Generador ficticio'), ('9001-11-02', 'Mural ficticio')) x(p, m) join public.equipos e on e.modelo = x.m;
select matches(pg_temp.v('w1') || pg_temp.v('w2'), '^[0-9]+$', '31. dos trabajos abiertos, uno con TOTAL y otro con BÁSICA');
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000111a3' where id in (pg_temp.v('w1')::bigint, pg_temp.v('w2')::bigint);
create function pg_temp.te(p text) returns bigint language sql security definer as $$ select id from public.trabajo_equipos where trabajo_id = pg_temp.v(p)::bigint and not anulado $$;
create function pg_temp.marcar(p_n text, p_c int, p_w text, p_art text, p_mas text default '') returns void language sql as $$
  select pg_temp.como(3, p_n, format('select public.fn_trabajo_pieza_marcar(p_clave => %s, p_trabajo_equipo_id => %s, p_articulo_id => %s, p_cantidad => 1%s)', pg_temp.c(p_c), pg_temp.te(p_w), pg_temp.art(p_art), p_mas)) $$;
create function pg_temp.quitar(p_c int, p_art text) returns void language sql as $$
  select pg_temp.como(3, 'q' || p_c, format('select public.fn_trabajo_pieza_quitar(%s, (select max(id) from public.trabajo_piezas where articulo_id = %s and baja_en is null))', pg_temp.c(p_c), pg_temp.art(p_art))) $$;

select pg_temp.marcar('m1', 70, 'w1', '9001-CAR');
select is(pg_temp.pieza('9001-CAR'), 'true SIN_CARGO DESGASTE', '32. sin decir la causa (móvil sin actualizar): desgaste; la carcasa la cubre la TOTAL');
select pg_temp.marcar('m1r', 70, 'w1', '9001-CAR', ', p_causa => ''DESGASTE''');
select is(pg_temp.v('m1r'), pg_temp.v('m1'), '33. reintentarla diciendo «desgaste» es la misma petición');
select pg_temp.quitar(71, '9001-CAR');
select pg_temp.marcar('m2', 72, 'w1', '9001-CAR', ', p_causa => ''CAIDA''');
select is(pg_temp.pieza('9001-CAR'), 'false POR_REVISAR CAIDA', '34. la misma carcasa por una caída: por revisar');
select pg_temp.marcar('m2r', 72, 'w1', '9001-CAR', ', p_causa => ''DESGASTE''');
select matches(pg_temp.v('m2r'), 'ya se usó con otros datos', '35. la misma clave con otra causa se rechaza');
select pg_temp.marcar('m3', 73, 'w1', '9001-FIL', ', p_causa => ''CAIDA''');
select is(pg_temp.pieza('9001-FIL'), 'true SIN_CARGO CAIDA', '36. otra pieza por una caída: la TOTAL la cubre');
select pg_temp.marcar('m4', 74, 'w1', '9001-LAM', ', p_causa => ''TRANSPORTE''');
select is(pg_temp.v('m4'), 'Di quién llevaba el equipo: King-Ozono, la agencia o el cliente', '37. rota en el transporte: hay que decir quién lo llevaba');
select pg_temp.marcar('m5', 75, 'w1', '9001-LAM', ', p_causa => ''TRANSPORTE'', p_transporte_por => ''AGENCIA''');
select is(pg_temp.pieza('9001-LAM'), 'true POR_REVISAR TRANSPORTE AGENCIA', '38. rota en el transporte: queda por revisar aunque la cobertura la cubra');
select pg_temp.marcar('m6', 76, 'w1', '9001-PLA', ', p_causa => ''CAIDA'', p_transporte_por => ''AGENCIA''');
select is(pg_temp.v('m6'), 'Quién llevaba el equipo solo se dice en una rotura en el transporte', '39. y solo entonces');
select pg_temp.como(2, 'rt', format('select public.fn_trabajo_pieza_revisar(%s, %s, ''NO_SE_COBRA'', ''Se reclama a la agencia (ficticio)'')', pg_temp.c(77), pg_temp.v('m5')));
select is(pg_temp.v('rt'), pg_temp.v('m5'), '40. la oficina la revisa como cualquier otro cargo');
select pg_temp.marcar('m7', 78, 'w2', '9001-CAR');
select is(pg_temp.pieza('9001-CAR'), 'false POR_REVISAR DESGASTE', '41. la BÁSICA no cubre la carcasa');
select pg_temp.como(3, 'opc', format('select string_agg(codigo || '':'' || cubierta || '':'' || array_to_string(causas_fuera, ''+''), '' '' order by codigo) || '' · '' || max(cobertura_nombre) || '' · '' || max(array_to_string(causas, ''+'')) from public.fn_trabajo_piezas_opciones(%s) where codigo in (''9001-CAR'', ''9001-PLA'')', pg_temp.te('w1')));
select is(pg_temp.v('opc'), '9001-CAR:true:CAIDA+MAL_USO+TRANSPORTE 9001-PLA:true:MAL_USO · Cobertura TOTAL · DESGASTE+CAIDA+TRANSPORTE+MAL_USO', '42. el técnico sabe qué pasará con cada causa; el mal uso se ofrece el último');
select pg_temp.marcar('m8', 81, 'w1', '9001-PLA', ', p_causa => ''MAL_USO''');
select is(pg_temp.pieza('9001-PLA'), 'false POR_REVISAR MAL_USO', '43. TOTAL: marcada como mal uso, la revisa la oficina');
select pg_temp.quitar(150, '9001-PLA');
select pg_temp.marcar('m9', 151, 'w1', '9001-PLA', ', p_causa => ''DESGASTE''');
select is(pg_temp.pieza('9001-PLA'), 'true SIN_CARGO DESGASTE', '43b. TOTAL: en la duda, desgaste, y se cubre');
select pg_temp.quitar(152, '9001-PLA');
select pg_temp.marcar('m10', 153, 'w2', '9001-FIL');
select is(pg_temp.pieza('9001-FIL'), 'true SIN_CARGO DESGASTE', '43c. BÁSICA: un móvil que no manda la causa sigue cubriendo');
select pg_temp.quitar(154, '9001-FIL');
select pg_temp.marcar('m11', 155, 'w2', '9001-FIL', ', p_causa => ''MAL_USO''');
select is(pg_temp.pieza('9001-FIL'), 'false POR_REVISAR MAL_USO', '43d. BÁSICA: marcada como mal uso, también la revisa la oficina');
-- Sigue siendo un parámetro: si una cobertura lo incluyera, se cubriría; si lo incluyen todas, no se ofrece.
select pg_temp.cob(1, 'mt' || c, 156 + n, jsonb_build_object('codigo', c, 'cubre_mal_uso', true)) from (values (1, 'TOTAL'), (2, 'SELECT')) x(n, c);
select pg_temp.revisar(79, 'Generador ficticio');
select pg_temp.marcar('m12', 159, 'w1', '9001-PLA', ', p_causa => ''MAL_USO''');
select pg_temp.como(3, 'opc2', format('select max(array_to_string(causas, ''+'')) from public.fn_trabajo_piezas_opciones(%s)', pg_temp.te('w1')));
select is(pg_temp.pieza('9001-PLA') || ' · ' || pg_temp.v('opc2'), 'true SIN_CARGO MAL_USO · DESGASTE+CAIDA+TRANSPORTE', '43e. con el parámetro puesto se cubre, y si lo cubren todas no se ofrece');
select pg_temp.cob(1, 'mf' || c, 160 + n, jsonb_build_object('codigo', c, 'cubre_mal_uso', false)) from (values (1, 'TOTAL'), (2, 'SELECT')) x(n, c);
select pg_temp.revisar(80, 'Generador ficticio'); select pg_temp.revisar(163, 'Mural ficticio');

-- ===== Cola del móvil =====
create function pg_temp.enviar(p_quien int, p_n text, p_c int, p_op text, p_args jsonb) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_movil_enviar(%s, %L, %L, now()) ->> ''estado''', pg_temp.c(p_c), p_op, p_args)) $$;
select pg_temp.enviar(3, 'c1', 90, 'trabajo_pieza_marcar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'articulo_id', pg_temp.art('9001-SIN'), 'causa', 'TRANSPORTE', 'transporte_por', 'KING_OZONO', 'cantidad', 2));
select is(pg_temp.v('c1') || ' ' || pg_temp.pieza('9001-SIN'), 'APLICADA true POR_REVISAR TRANSPORTE KING_OZONO', '44. por la cola, con su causa');
select pg_temp.enviar(3, 'c1r', 90, 'trabajo_pieza_marcar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'articulo_id', pg_temp.art('9001-SIN'), 'causa', 'TRANSPORTE', 'transporte_por', 'KING_OZONO', 'cantidad', 2));
select is(pg_temp.v('c1r') || (select count(*) from public.trabajo_piezas where articulo_id = pg_temp.art('9001-SIN')), 'APLICADA1', '45. reenviarla no la repite');
select pg_temp.enviar(3, 'c2', 91, 'trabajo_pieza_quitar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'articulo_id', pg_temp.art('9001-SIN')));
select pg_temp.enviar(3, 'c2r', 91, 'trabajo_pieza_quitar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'articulo_id', pg_temp.art('9001-SIN')));
select is(pg_temp.v('c2') || pg_temp.v('c2r') || (select count(*) from public.trabajo_piezas where articulo_id = pg_temp.art('9001-SIN') and baja_en is null), 'APLICADAAPLICADA0', '46. y se quita, también reenviándolo');
select pg_temp.enviar(3, 'c3', 92, 'trabajo_pieza_marcar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'articulo_id', pg_temp.art('9001-SIN')));
select is(pg_temp.pieza('9001-SIN'), 'true SIN_CARGO DESGASTE', '47. sin causa, desgaste');
select pg_temp.enviar(3, 'c3m', 164, 'trabajo_pieza_marcar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w2'), 'articulo_id', pg_temp.art('9001-LAM'), 'causa', 'MAL_USO'));
select is(pg_temp.v('c3m') || ' ' || pg_temp.pieza('9001-LAM') || ' ' || (select count(*) from public.pedido_lineas), 'APLICADA false POR_REVISAR MAL_USO 0', '47b. mal uso por la cola: por revisar, sin escribir nada en el pedido');
select pg_temp.enviar(4, 'c4', 93, 'trabajo_pieza_marcar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'articulo_id', pg_temp.art('9001-FIL')));
select is(pg_temp.v('c4') || (select count(*) from public.conflictos), 'Ese trabajo no es tuyo0', '48. otro técnico no puede, ni deja un conflicto');
select pg_temp.enviar(3, 'c5', 94, 'trabajo_equipo_diagnosticar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w1'), 'averia', 'Ficticia'));
select is(pg_temp.v('c5'), 'El diagnóstico es de los trabajos de reparación y de diagnóstico', '49. las operaciones que ya había siguen en su sitio');

-- ===== Una cobertura nueva, sin programar =====
select pg_temp.cob(1, 'n1', 100, '{"nombre": "Cobertura Plata ficticia"}');
select is(pg_temp.v('n1'), 'Di cuántos viajes de ida y de vuelta incluye, o que no hay límite', '50. los viajes no se suponen');
select pg_temp.cob(1, 'n2', 101, jsonb_build_object('nombre', 'Cobertura Plata ficticia', 'viajes_ida', 2, 'viajes_vuelta', null, 'familias', jsonb_build_array(jsonb_build_object('familia_id', pg_temp.fam('Otras')))));
select is(pg_temp.v('n2'), 'PLATAFICTICIA', '51. la clave sale del nombre');
select is((select cubre_mal_uso from public.coberturas where codigo = 'PLATAFICTICIA'), false, '51b. y nace sin incluir el mal uso');
select pg_temp.cob(1, 'n2r', 101, jsonb_build_object('nombre', 'Cobertura Plata ficticia', 'viajes_ida', 2, 'viajes_vuelta', null, 'familias', jsonb_build_array(jsonb_build_object('familia_id', pg_temp.fam('Otras')))));
select is(pg_temp.v('n2r') || (select count(*) from public.coberturas), 'PLATAFICTICIA3', '52. reintentar no crea otra');
select pg_temp.cob(1, 'n3', 102, '{"nombre": "cobertura plata FICTICIA", "viajes_ida": 1, "viajes_vuelta": 1}');
select is(pg_temp.v('n3'), 'Ya hay una cobertura que se llama «cobertura plata FICTICIA»', '53. dos no se llaman igual');
select is(pg_temp.revisados(), 'ninguno', '54. una cobertura nueva hay que revisarla en cada modelo antes de calcular nada');
select pg_temp.como(1, 'n4', format('select public.fn_plan_cobertura(%s, ''9001-11-03'', ''PLATAFICTICIA'')', pg_temp.c(103)));
select is(pg_temp.v('n4'), '9001-11-03', '55. se puede poner en un plan');
select pg_temp.cob(1, 'n5', 104, '{"codigo": "PLATAFICTICIA", "activa": false}');
select pg_temp.como(1, 'n6', format('select public.fn_plan_cobertura(%s, ''9001-11-01'', ''PLATAFICTICIA'')', pg_temp.c(105)));
select is(pg_temp.v('n6') || ' ' || (select cobertura from public.planes where id = '9001-11-03'), '«Cobertura Plata ficticia» está desactivada: elige otra cobertura PLATAFICTICIA', '56. desactivada, no se pone en otros planes y el que la tiene la conserva');
select pg_temp.cob(1, 'n7', 106, '{"codigo": "SELECT", "familias": [{"familia_id": 999999}]}');
select is(pg_temp.v('n7'), 'Alguna familia no existe: vuelve a abrir la cobertura', '57. una familia que no existe se rechaza');
select pg_temp.cob(1, 'n8', 107, '{"codigo": "SELECT", "precio": 1}');
select is(pg_temp.v('n8'), 'La cobertura trae campos desconocidos', '58. y un campo que no existe');

-- ===== Viajes =====
select is((select viajes_incluidos::text from public.trabajos where id = pg_temp.v('w2')::bigint), '{"ida": 1, "vuelta": 2}', '59. los viajes incluidos se congelan al abrir el trabajo');
select pg_temp.cob(1, 'vj', 110, '{"codigo": "SELECT", "viajes_ida": 1, "viajes_vuelta": 1}');
select is((select viajes_incluidos::text from public.trabajos where id = pg_temp.v('w2')::bigint), '{"ida": 1, "vuelta": 2}', '60. cambiar la cobertura después no toca lo abierto');
select pg_temp.como(1, 'pc3', format('select public.fn_plan_cobertura(%s, ''9001-11-03'', ''SELECT'')', pg_temp.c(111)));
select pg_temp.como(1, 'w3', format('select public.fn_trabajo_abrir(%s, ''9001-11-03'', ''MANTENIMIENTO'', ''CANTIDAD'', 3)', pg_temp.c(112)));
insert into public.salidas (fecha, tecnico_id, estado) select current_date - 9 + n, '00000000-0000-0000-0000-0000000111a3', 'CONFIRMADA' from generate_series(1, 8) n;
create function pg_temp.sal(n int) returns bigint language sql security definer as $$ select id from public.salidas where fecha = current_date - 9 + n and tecnico_id = '00000000-0000-0000-0000-0000000111a3' $$;
create function pg_temp.parada(p_n text, p_sal int, p_w text, p_accion text) returns void language sql as $$
  with x as (insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion) select pg_temp.sal(p_sal), t.plan_id, t.id, coalesce((select max(orden) from public.paradas where salida_id = pg_temp.sal(p_sal)), 0) + 1, p_accion
             from public.trabajos t where t.id = pg_temp.v(p_w)::bigint returning id) insert into k select p_n, id::text from x $$;
create function pg_temp.viajes(p_w text) returns text language sql security definer as $$
  select coalesce(string_agg(accion || ':' || idas || '/' || coalesce(idas_incluidas::text, '-') || ',' || vueltas || '/' || coalesce(vueltas_incluidas::text, '-') || case when ida_de_mas or vuelta_de_mas then ' de más' else '' end, ' · ' order by fecha, parada_id), 'ninguno')
  from public.v_viajes_trabajo where trabajo_id = pg_temp.v(p_w)::bigint $$;
select pg_temp.parada('p1', 1, 'w3', 'RECOGIDA');
select is(pg_temp.viajes('w3'), 'ninguno', '61. una visita sin hacer no cuenta');
select pg_temp.enviar(3, 'r2', 114, 'trabajo_recoger', jsonb_build_object('trabajo_id', pg_temp.v('w3')::bigint, 'fecha', current_date, 'parada_id', pg_temp.v('p1')::bigint));
select is(pg_temp.viajes('w3'), 'RECOGIDA:1/1,0/1', '62. la recogida hecha es un viaje de ida');
-- Entrega en dos veces: primero uno y otro día los que faltan.
create function pg_temp.entregar(p_n text, p_c int, p_parada text, p_cantidad int) returns void language sql as $$
  select pg_temp.como(1, p_n || 't', format('select public.fn_trabajo_equipo_terminar(%s, %s, current_date, %s)', pg_temp.c(p_c),
    (select id from public.trabajo_equipos where trabajo_id = pg_temp.v('w3')::bigint and not anulado and situacion not in ('TERMINADO', 'ENTREGADO')), p_cantidad));
  select pg_temp.enviar(3, p_n, p_c + 1, 'trabajo_entregar', jsonb_build_object('trabajo_id', pg_temp.v('w3')::bigint, 'fecha', current_date, 'parada_id', pg_temp.v(p_parada)::bigint,
    'filas', (select jsonb_agg(id) from public.trabajo_equipos where trabajo_id = pg_temp.v('w3')::bigint and not anulado and situacion = 'TERMINADO'))) $$;
select pg_temp.parada('p1b', 2, 'w3', 'ENTREGA');
select pg_temp.entregar('en1', 130, 'p1b', 1);
select pg_temp.parada('p2', 3, 'w3', 'ENTREGA');
select is(pg_temp.viajes('w3'), 'RECOGIDA:1/1,0/1 · ENTREGA:1/1,1/1', '63. y la entrega de una parte, uno de vuelta');
select pg_temp.entregar('en2', 134, 'p2', 2);
select is(pg_temp.viajes('w3'), 'RECOGIDA:1/1,0/1 · ENTREGA:1/1,1/1 · ENTREGA:1/1,2/1 de más', '64. volver otro día con el resto pasa de lo incluido');
select pg_temp.parada('p3', 4, 'w3', 'ENTREGA');
select pg_temp.como(3, 'pos', format('select public.fn_parada_posponer(%s, %s, ''CENTRO_CERRADO'', null)', pg_temp.c(116), pg_temp.v('p3')));
select is(pg_temp.v('pos') || pg_temp.viajes('w3'), pg_temp.v('p3') || 'RECOGIDA:1/1,0/1 · ENTREGA:1/1,1/1 · ENTREGA:1/1,2/1 de más', '65. una visita pospuesta (fallida) no cuenta');
select pg_temp.como(3, 'vr_tec', format('select public.fn_viaje_revisar(%s, %s, ''EN_PEDIDO'')', pg_temp.c(117), pg_temp.v('p2')));
select is(pg_temp.v('vr_tec'), 'Solo oficina y administración revisan los cargos', '66. el técnico no revisa viajes');
select pg_temp.como(2, 'vr_bien', format('select public.fn_viaje_revisar(%s, %s, ''EN_PEDIDO'')', pg_temp.c(118), pg_temp.v('p1')));
select is(pg_temp.v('vr_bien'), 'Ese viaje no pasa de los incluidos: no hay cargo que revisar', '67. un viaje incluido no tiene cargo');
select pg_temp.como(2, 'vr_nota', format('select public.fn_viaje_revisar(%s, %s, ''NO_SE_COBRA'')', pg_temp.c(119), pg_temp.v('p2')));
select is(pg_temp.v('vr_nota'), 'Explica por qué no se cobra', '68. no cobrarlo pide el motivo');
select pg_temp.como(2, 'vr', format('select public.fn_viaje_revisar(%s, %s, ''NO_SE_COBRA'', ''Fallo nuestro (ficticio)'')', pg_temp.c(120), pg_temp.v('p2')));
select is(pg_temp.v('vr') || (select revision from public.v_viajes_trabajo where parada_id = pg_temp.v('p2')::bigint), pg_temp.v('p2') || 'NO_SE_COBRA', '69. con el motivo, queda revisado');
select is((select count(*)::int from public.pedido_lineas), 0, '70. nada se cobra solo');
-- Mantenimiento en el centro: ida y vuelta a la vez.
select pg_temp.parada('p4', 4, 'w2', 'MANTENIMIENTO_CENTRO');
select pg_temp.como(3, 'nr', format('select public.fn_trabajo_no_realizado(%s, %s, current_date - 5, ''Falta material nuestro (ficticio)'')', pg_temp.c(121), pg_temp.v('w2')));
select pg_temp.parada('p5', 6, 'w2', 'MANTENIMIENTO_CENTRO');
select pg_temp.enviar(3, 't2', 122, 'trabajo_equipo_terminar', jsonb_build_object('trabajo_equipo_id', pg_temp.te('w2'), 'fecha', current_date, 'parada_id', pg_temp.v('p5')::bigint));
select pg_temp.como(3, 'res', format('select public.fn_trabajo_registrar_resultado(%s, %s, current_date)', pg_temp.c(123), pg_temp.v('w2')));
select is(pg_temp.viajes('w2'), 'MANTENIMIENTO_CENTRO:1/1,1/2', '71. la visita «No realizado» no cuenta; la que se hizo, una ida y una vuelta');
select is((select count(*)::int from public.v_viajes_trabajo where trabajo_id = pg_temp.v('w1')::bigint), 0, '72. sin paradas, sin viajes');
select pg_temp.parada('p6', 5, 'w1', 'RECOGIDA'); select pg_temp.parada('p7', 7, 'w1', 'ENTREGA'); select pg_temp.parada('p8', 8, 'w1', 'ENTREGA');
select pg_temp.como(2, 'reco', format('select public.fn_trabajo_recoger(%s, %s, current_date)', pg_temp.c(140), pg_temp.v('w1')));
select pg_temp.como(2, 'tero', format('select public.fn_trabajo_equipo_terminar(%s, %s, current_date)', pg_temp.c(141), pg_temp.te('w1')));
select pg_temp.como(2, 'ento', format('select public.fn_trabajo_entregar(%s, %s, current_date, array[%s]::bigint[])', pg_temp.c(142), pg_temp.v('w1'), pg_temp.te('w1')));
select is(pg_temp.viajes('w1'), 'RECOGIDA:1/-,0/- · ENTREGA:1/-,1/-', '73. registrado por la oficina: una entrega es un viaje, aunque hubiera dos visitas previstas');
-- P2 de R-108: un trabajo abierto antes de que se contaran los viajes. La migración le pone `viajes_desde`; aquí, a mano.
update public.trabajos set viajes_desde = now() + interval '1 hour' where id = pg_temp.v('w3')::bigint;
select is(pg_temp.viajes('w3'), 'RECOGIDA:1/1,0/1 · ENTREGA:1/1,1/1 · ENTREGA:1/1,2/1', '73b. lo hecho antes se ve y se cuenta, pero no sale como cargo por revisar');
update public.trabajos set viajes_desde = now() - interval '1 hour' where id = pg_temp.v('w3')::bigint;
select is(pg_temp.viajes('w3'), 'RECOGIDA:1/1,0/1 · ENTREGA:1/1,1/1 · ENTREGA:1/1,2/1 de más', '73c. lo hecho después se cuenta con normalidad');
select is((select count(*)::int from public.trabajos where viajes_desde is not null), 1, '73d. los trabajos nuevos no llevan esa fecha');
select pg_temp.como(4, 'v_tec', 'select count(*) from public.trabajo_viajes_revisiones');
select is(pg_temp.v('v_tec'), '0', '74. el técnico no ve las revisiones de cargos');
select * from finish();
rollback;
