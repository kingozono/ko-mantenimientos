-- Catálogo de artículos, importador de Líder y escandallo por modelo. Los dan de alta y cambian Oficina y Administración;
-- el técnico no los toca ni los lee directamente (llevan precio). Solo usuarios y artículos ficticios (códigos 9001-…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000091a1'), ('00000000-0000-0000-0000-0000000091a2'),
  ('00000000-0000-0000-0000-0000000091a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000091a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000091a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000091a3', 'Técnico ficticio', 'tecnico', true);
insert into public.modelos_equipos (nombre) values ('Modelo ficticio 9001');

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.importar(p_clave text, p_filas jsonb) returns text language sql as $$
  select pg_temp.intentar(format('insert into k select %L, public.fn_articulos_importar(%L, %L)::text', 'r' || p_clave, p_clave, p_filas)) $$;
create function pg_temp.resultado(p_clave text) returns text language sql as $$ select v from k where n = 'r' || p_clave $$;
create function pg_temp.art(p_codigo text) returns text language sql security definer as $$
  select a.descripcion || ' · ' || coalesce(a.pvp_centimos::text, '-') || ' · ' || a.origen || ' · ' || a.vigente::text
  from public.articulos a where a.codigo = p_codigo $$;
create function pg_temp.id_art(p_codigo text) returns bigint language sql security definer as $$
  select id from public.articulos where codigo = p_codigo $$;
create function pg_temp.modelo() returns bigint language sql security definer as $$
  select id from public.modelos_equipos where nombre = 'Modelo ficticio 9001' $$;
create function pg_temp.piezas() returns text language sql security definer as $$
  select coalesce(string_agg(a.codigo || 'x' || mp.cantidad, ',' order by mp.orden), '')
  from public.modelo_piezas mp join public.articulos a on a.id = mp.articulo_id where mp.modelo_id = pg_temp.modelo() and mp.baja_en is null $$;
create function pg_temp.filas_piezas() returns text language sql security definer as $$
  select count(*) filter (where baja_en is null) || ' vigentes, ' || count(*) filter (where baja_en is not null) || ' de baja'
  from public.modelo_piezas where modelo_id = pg_temp.modelo() $$;
create function pg_temp.ficha(p_codigo text) returns text language sql security definer as $$
  select concat_ws(' | ', a.descripcion, a.pvp_centimos, a.iva_porcentaje, a.es_servicio, a.vigente, a.familia_codigo, a.familia_nombre, a.unidad, a.origen)
  from public.articulos a where a.codigo = p_codigo $$;

-- ===== Importar =====
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
-- Desde 20261224110000 la familia tiene que existir: se crea con su función.
insert into k select 'fam', public.fn_familia_articulos_guardar('00000000-0000-0000-0000-000000091b00', '{"codigo": "F9", "nombre": "Familia ficticia"}')::text;
insert into k select 'x1', pg_temp.importar('00000000-0000-0000-0000-000000091b01', '[
  {"codigo": "09001001", "descripcion": "Lámpara ficticia", "pvp_centimos": 1250, "iva_porcentaje": 21, "es_servicio": false, "vigente": true, "familia_codigo": "F9", "familia_nombre": "Familia ficticia", "unidad": "UD"},
  {"codigo": "09001002", "descripcion": "Filtro ficticio", "pvp_centimos": "300", "iva_porcentaje": "21.00"},
  {"codigo": "09001003", "descripcion": "Hora de técnico ficticia", "es_servicio": true, "unidad": "H"}
]'::jsonb);
reset role;
select is(pg_temp.resultado('00000000-0000-0000-0000-000000091b01'), '{"nuevos": 3, "sin_cambios": 0, "actualizados": 0}',
  '1. la oficina importa tres artículos nuevos');
select is(pg_temp.art('09001001'), 'Lámpara ficticia · 1250 · LIDER · true', '2. con su precio, origen Líder y vigente');
select is((select count(*)::int from public.articulos where codigo like '09001%' and codigo ~ '^0'), 3,
  '3. el código es texto: conserva los ceros a la izquierda');
select is((select es_servicio from public.articulos where codigo = '09001003'), true, '4. guarda si es de servicio');
select is((select es_servicio from public.articulos where codigo = '09001002'), null::boolean,
  '5. si el fichero no dice si es servicio, queda sin saber (no se inventa)');

-- Reimportar: uno cambia, otro igual, uno nuevo; el que no viene no se toca.
select pg_temp.como('00000000-0000-0000-0000-0000000091a2');
set local role authenticated;
insert into k select 'x2', pg_temp.importar('00000000-0000-0000-0000-000000091b02', '[
  {"codigo": "09001001", "descripcion": "Lámpara ficticia", "pvp_centimos": 1300, "iva_porcentaje": 21, "es_servicio": false, "vigente": true, "familia_codigo": "F9", "familia_nombre": "Familia ficticia", "unidad": "UD"},
  {"codigo": "09001002", "descripcion": "Filtro ficticio", "pvp_centimos": 300, "iva_porcentaje": 21},
  {"codigo": "09001004", "descripcion": "Transformador ficticio", "vigente": false}
]'::jsonb);
reset role;
select is(pg_temp.resultado('00000000-0000-0000-0000-000000091b02'), '{"nuevos": 1, "sin_cambios": 1, "actualizados": 1}',
  '6. reimportar cuenta nuevos, cambiados y sin cambios');
select is(pg_temp.art('09001001'), 'Lámpara ficticia · 1300 · LIDER · true', '7. el precio se actualiza');
select ok(pg_temp.art('09001003') is not null, '8. el que no viene en el fichero no se borra ni se da de baja');
select is((select vigente from public.articulos where codigo = '09001004'), false, '9. guarda si está vigente');

-- Reintento con la misma clave: mismo resultado, sin repetir el evento.
select pg_temp.como('00000000-0000-0000-0000-0000000091a2');
set local role authenticated;
select is(public.fn_articulos_importar('00000000-0000-0000-0000-000000091b02', '[
  {"codigo": "09001001", "descripcion": "Lámpara ficticia", "pvp_centimos": 1300, "iva_porcentaje": 21, "es_servicio": false, "vigente": true, "familia_codigo": "F9", "familia_nombre": "Familia ficticia", "unidad": "UD"},
  {"codigo": "09001002", "descripcion": "Filtro ficticio", "pvp_centimos": 300, "iva_porcentaje": 21},
  {"codigo": "09001004", "descripcion": "Transformador ficticio", "vigente": false}
]'::jsonb)::text, '{"nuevos": 1, "sin_cambios": 1, "actualizados": 1}', '10. un reintento devuelve el mismo resultado');
reset role;
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000091b02'), 1,
  '11. y deja un solo evento');

-- Todo o nada
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k select 'x3', pg_temp.importar('00000000-0000-0000-0000-000000091b03',
  '[{"codigo": "09001005", "descripcion": "Bueno"}, {"codigo": "09001006", "descripcion": ""}]'::jsonb);
insert into k values ('rep', pg_temp.importar('00000000-0000-0000-0000-000000091b04',
  '[{"codigo": "09001007", "descripcion": "A"}, {"codigo": "09001007", "descripcion": "B"}]'::jsonb));
insert into k values ('precio', pg_temp.importar('00000000-0000-0000-0000-000000091b05',
  '[{"codigo": "09001008", "descripcion": "A", "pvp_centimos": "12,50"}]'::jsonb));
reset role;
select ok(pg_temp.art('09001005') is null, '12. una fila sin descripción tumba el fichero entero: no se guarda ninguna');
select is((select v from k where n = 'rep'), 'El fichero repite algún código: 09001007', '13. un código repetido se rechaza');
select is((select v from k where n = 'precio'), 'El precio del artículo 09001008 no es un número de céntimos',
  '14. un precio que no es un número se rechaza');

-- ===== El técnico no toca =====
select pg_temp.como('00000000-0000-0000-0000-0000000091a3');
set local role authenticated;
insert into k values ('tec_imp', pg_temp.importar('00000000-0000-0000-0000-000000091b06', '[{"codigo": "09001009", "descripcion": "X"}]'::jsonb));
insert into k values ('tec_directo', pg_temp.intentar($$update public.articulos set pvp_centimos = 1 where codigo = '09001001'$$));
insert into k values ('tec_lee', (select count(*)::text from public.articulos where codigo like '09001%'));
reset role;
select is((select v from k where n = 'tec_imp'), 'Solo oficina y administración importan artículos', '15. el técnico no importa');
select is(pg_temp.art('09001001'), 'Lámpara ficticia · 1300 · LIDER · true', '16. ni escribe directamente en la tabla');
select is((select v from k where n = 'tec_lee'), '0', '17. ni lee el catálogo directamente: lleva el PVP (24/12). Sus piezas le llegan por fn_trabajo_piezas_opciones, sin precio');

-- ===== Alta a mano =====
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k values ('manual', pg_temp.intentar($$select public.fn_articulo_guardar('00000000-0000-0000-0000-000000091c01',
  '{"codigo": "09001010", "descripcion": "Interruptor ficticio", "pvp_centimos": 500}')$$));
insert into k values ('lider', pg_temp.intentar($$select public.fn_articulo_guardar('00000000-0000-0000-0000-000000091c02',
  '{"codigo": "09001001", "descripcion": "Cambiada a mano"}')$$));
reset role;
select is(pg_temp.art('09001010'), 'Interruptor ficticio · 500 · MANUAL · true', '18. alta a mano: queda pendiente de Líder (MANUAL)');
select is((select v from k where n = 'lider'), 'El artículo 09001001 viene de Líder: aquí solo se cambian su familia y su grupo/modelo. Lo demás se corrige en Líder y se vuelve a importar',
  '19. un artículo importado no se cambia a mano');
select pg_temp.como('00000000-0000-0000-0000-0000000091a2');
set local role authenticated;
insert into k select 'x4', pg_temp.importar('00000000-0000-0000-0000-000000091b07', '[{"codigo": "09001010", "descripcion": "Interruptor ficticio", "pvp_centimos": 500}]'::jsonb);
reset role;
select is(pg_temp.art('09001010'), 'Interruptor ficticio · 500 · LIDER · true', '20. cuando llega de Líder deja de estar pendiente');

-- ===== Importación parcial: lo que no viene no se toca (P1 del dictamen del 20/12) =====
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k select 'p1', pg_temp.importar('00000000-0000-0000-0000-000000091e01',
  '[{"codigo": "09001020", "descripcion": "Pieza ficticia", "pvp_centimos": 700, "iva_porcentaje": 10, "es_servicio": false, "vigente": false, "familia_codigo": "F9", "familia_nombre": "Familia ficticia", "unidad": "UD"}]'::jsonb);
insert into k select 'p2', pg_temp.importar('00000000-0000-0000-0000-000000091e02',
  '[{"codigo": "09001020", "descripcion": "Pieza ficticia renombrada"}]'::jsonb);
reset role;
select is(pg_temp.ficha('09001020'), 'Pieza ficticia renombrada | 700 | 10.00 | f | f | F9 | Familia ficticia | UD | LIDER',
  '28. reimportar solo con código y descripción conserva todo lo demás, también «no vigente»');
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k select 'p3', pg_temp.importar('00000000-0000-0000-0000-000000091e03', '[{"codigo": "09001020", "descripcion": "Pieza ficticia renombrada", "vigente": true}]'::jsonb);
reset role;
select is((select vigente from public.articulos where codigo = '09001020'), true, '29. «Vigente = sí» lo reactiva');
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k select 'p4', pg_temp.importar('00000000-0000-0000-0000-000000091e04', '[{"codigo": "09001020", "descripcion": "Pieza ficticia renombrada", "vigente": false}]'::jsonb);
insert into k values ('p5', pg_temp.importar('00000000-0000-0000-0000-000000091e05',
  '[{"codigo": "09001021", "descripcion": "Otra"}, {"codigo": "09001020", "descripcion": "X", "vigente": "quizá"}]'::jsonb));
insert into k values ('p6', pg_temp.importar('00000000-0000-0000-0000-000000091e06',
  '[{"codigo": "09001020", "descripcion": "X", "es_servicio": "puede"}]'::jsonb));
insert into k values ('p7', pg_temp.importar('00000000-0000-0000-0000-000000091e07',
  '[{"codigo": "09001020", "descripcion": "X", "vigente": null}]'::jsonb));
reset role;
select is((select vigente from public.articulos where codigo = '09001020'), false, '30. «Vigente = no» lo deja no vigente');
select is((select v from k where n = 'p5'), '«Vigente» del artículo 09001020 tiene que ser sí o no', '31. un «vigente» no válido tumba el lote');
select ok(pg_temp.art('09001021') is null and pg_temp.ficha('09001020') like 'Pieza ficticia renombrada%',
  '32. y no se guarda ninguna fila del lote (todo o nada)');
select is((select v from k where n = 'p6'), '«Es de servicio» del artículo 09001020 tiene que ser sí o no', '33. un «es de servicio» no válido también');
select is((select v from k where n = 'p7'), '«Vigente» del artículo 09001020 tiene que ser sí o no', '34. «vigente» vacío explícito no vale');

-- ===== Escandallo: nada se borra (P0 del dictamen del 20/12) =====
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k values ('esc', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)',
  '00000000-0000-0000-0000-000000091d01', pg_temp.modelo(),
  jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001001'), 'cantidad', 2),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001002')),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001010'))))));
reset role;
select is((select v from k where n = 'esc'), 'ok', '21. la oficina guarda las tres piezas de un modelo');
select is(pg_temp.piezas(), '09001001x2,09001002x1,09001010x1', '22. en su orden, con su cantidad (1 si no se dice)');

-- Cambiar una cantidad
select pg_temp.como('00000000-0000-0000-0000-0000000091a2');
set local role authenticated;
insert into k values ('esc_cant', (public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000091d02', pg_temp.modelo(),
  jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001001'), 'cantidad', 3),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001002')),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001010')))))::text);
reset role;
select is(pg_temp.piezas() || ' · ' || pg_temp.filas_piezas(), '09001001x3,09001002x1,09001010x1 · 3 vigentes, 1 de baja',
  '23. cambiar una cantidad da de baja solo esa fila y añade la nueva: lo demás no se toca');

-- Cambiar el orden y retirar una pieza
select pg_temp.como('00000000-0000-0000-0000-0000000091a2');
set local role authenticated;
insert into k values ('esc_orden', (public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000091d03', pg_temp.modelo(),
  jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001010')),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001001'), 'cantidad', 3))))::text);
-- Reintento con la misma clave
insert into k values ('esc_reint', (public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000091d03', pg_temp.modelo(),
  jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001010')),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001001'), 'cantidad', 3))))::text);
reset role;
select is(pg_temp.piezas(), '09001010x1,09001001x3', '24. cambiar el orden y retirar una pieza: la composición vigente queda bien, sin duplicados');
select is(pg_temp.filas_piezas(), '2 vigentes, 4 de baja', '25. y el histórico se conserva entero: nada se ha borrado');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000091d03'), 1,
  '26. un reintento con la misma clave no cambia nada ni duplica el evento');
select is((select jsonb_array_length(datos -> 'antes') || '>' || jsonb_array_length(datos -> 'despues')
           from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000091d03'), '3>2',
  '35. el evento guarda las piezas de antes y de después');

select pg_temp.como('00000000-0000-0000-0000-0000000091a2');
set local role authenticated;
insert into k values ('esc_rep', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)',
  '00000000-0000-0000-0000-000000091d04', pg_temp.modelo(),
  jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001001')),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001001'))))));
insert into k values ('esc_falta', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)',
  '00000000-0000-0000-0000-000000091d05', pg_temp.modelo(), '[{"articulo_id": 0}]')));
insert into k values ('esc_cero', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)',
  '00000000-0000-0000-0000-000000091d06', pg_temp.modelo(), jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001001'), 'cantidad', 0)))));
reset role;
select is((select v from k where n = 'esc_rep'), 'Una pieza está repetida: indica su cantidad en lugar de ponerla dos veces',
  '36. una pieza repetida se rechaza');
select is((select v from k where n = 'esc_falta'), 'Alguna pieza no está en el catálogo de artículos',
  '37. una pieza que no está en el catálogo se rechaza');
select is((select v from k where n = 'esc_cero'), 'Cada pieza necesita un artículo, una cantidad entre 1 y 999 y, si se indica, qué cobertura la incluye (sí o no)',
  '38. una cantidad de cero se rechaza');

select pg_temp.como('00000000-0000-0000-0000-0000000091a3');
set local role authenticated;
insert into k values ('tec_esc', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)',
  '00000000-0000-0000-0000-000000091d07', pg_temp.modelo(), '[]')));
insert into k values ('tec_directo_esc', pg_temp.intentar(format('update public.modelo_piezas set cantidad = 9 where modelo_id = %s', pg_temp.modelo())));
reset role;
select is((select v from k where n = 'tec_esc'), 'Solo oficina y administración cambian las piezas de un modelo',
  '27. el técnico no cambia el escandallo');
select is(pg_temp.piezas(), '09001010x1,09001001x3', '39. ni escribiendo en la tabla');

-- Un artículo dado de alta a mano, puesto en el escandallo y luego importado de Líder conserva su identidad y su sitio.
select pg_temp.como('00000000-0000-0000-0000-0000000091a1');
set local role authenticated;
insert into k values ('m30', public.fn_articulo_guardar('00000000-0000-0000-0000-000000091f01', '{"codigo": "09001030", "descripcion": "Base de conexión ficticia"}')::text);
insert into k values ('esc30', (public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000091f02', pg_temp.modelo(),
  jsonb_build_array(jsonb_build_object('articulo_id', pg_temp.id_art('09001010')),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001001'), 'cantidad', 3),
                    jsonb_build_object('articulo_id', pg_temp.id_art('09001030')))))::text);
insert into k select 'imp30', pg_temp.importar('00000000-0000-0000-0000-000000091f03', '[{"codigo": "09001030", "descripcion": "Base de conexión ficticia"}]'::jsonb);
reset role;
select is((select a.id::text || ' ' || a.origen || ' ' || count(mp.id) from public.articulos a
           join public.modelo_piezas mp on mp.articulo_id = a.id and mp.baja_en is null
           where a.codigo = '09001030' group by a.id), (select v from k where n = 'm30') || ' LIDER 1',
  '40. un artículo manual que llega de Líder conserva su identidad y su sitio en el escandallo');

select * from finish();
rollback;
