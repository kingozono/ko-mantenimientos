-- #545 · Cobertura TOTAL/SELECT por modelo, cobertura del plan congelada en el trabajo, y piezas cambiadas que marca el
-- técnico (permiso aprobado el 20/12) con su cargo automático en el pedido. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000093a1'), ('00000000-0000-0000-0000-0000000093a2'),
  ('00000000-0000-0000-0000-0000000093a3'), ('00000000-0000-0000-0000-0000000093a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000093a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000093a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000093a3', 'Técnico ficticio A', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000093a4', 'Técnico ficticio B', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '93' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-93-01', c.id, 12 from public.centros c where c.numero = '93';
insert into public.equipos (centro_id, modelo) select id, 'Modelo ficticio 9301' from public.centros where numero = '93';

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.art(p_codigo text) returns bigint language sql security definer as $$ select id from public.articulos where codigo = p_codigo $$;
create function pg_temp.modelo() returns bigint language sql security definer as $$ select id from public.modelos_equipos where nombre = 'Modelo ficticio 9301' $$;
create function pg_temp.te() returns bigint language sql security definer as $$ select v::bigint from k where n = 'te' $$;
create function pg_temp.marcar(p_clave text, p_codigo text, p_cantidad int default 1) returns text language sql as $$
  select pg_temp.intentar(format('insert into k select %L, public.fn_trabajo_pieza_marcar(%L, %s, %s, %s)::text',
    'm' || p_clave, p_clave, pg_temp.te(), pg_temp.art(p_codigo), p_cantidad)) $$;
create function pg_temp.pieza(p_codigo text) returns text language sql security definer as $$
  select coalesce(tp.cubierta::text, 'pendiente') || ' ' || tp.cargo
  from public.trabajo_piezas tp
  where tp.trabajo_equipo_id = pg_temp.te() and tp.articulo_id = pg_temp.art(p_codigo) order by tp.id desc limit 1 $$;

-- Catálogo de artículos y escandallo del modelo, con sus coberturas (por la oficina).
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
insert into k select 'imp', public.fn_articulos_importar('00000000-0000-0000-0000-000000093b01', '[
  {"codigo": "09301001", "descripcion": "Lámpara ficticia", "pvp_centimos": 1250},
  {"codigo": "09301002", "descripcion": "Carcasa ficticia", "pvp_centimos": 5000},
  {"codigo": "09301003", "descripcion": "Filtro ficticio sin precio"},
  {"codigo": "09301004", "descripcion": "Interruptor ficticio", "pvp_centimos": 400},
  {"codigo": "09301005", "descripcion": "Limpieza ficticia", "pvp_centimos": 2000, "es_servicio": true}]')::text;
-- 24/12: qué cubre cada cobertura en un modelo lo cambia administración.
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000093a2');
set local role authenticated;
insert into k values ('esc', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)', '00000000-0000-0000-0000-000000093b02', pg_temp.modelo(),
  jsonb_build_array(
    jsonb_build_object('articulo_id', pg_temp.art('09301001'), 'cantidad', 2, 'cubre_total', true, 'cubre_select', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301002'), 'cubre_total', false, 'cubre_select', false),
    jsonb_build_object('articulo_id', pg_temp.art('09301003'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301004'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301005'), 'cubre_total', true, 'cubre_select', true)))));
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
insert into k values ('ofi_plan', pg_temp.intentar($$select public.fn_plan_cobertura('00000000-0000-0000-0000-000000093b03', '9001-93-01', 'SELECT')$$));
reset role;
select is((select string_agg(nombre, ', ' order by orden) from public.coberturas), 'Cobertura TOTAL, Cobertura BÁSICA',
  '1. las dos coberturas, con su nombre (la BÁSICA es la de código SELECT, 24/12)');
select is((select v from k where n = 'esc'), 'ok', '2. administración marca qué cubre cada modalidad en el escandallo del modelo');
select is((select v from k where n = 'ofi_plan'), 'Solo administración cambia la cobertura de un plan', '3. la oficina no cambia la cobertura de un plan');

select pg_temp.como('00000000-0000-0000-0000-0000000093a2');
set local role authenticated;
insert into k values ('adm_plan', public.fn_plan_cobertura('00000000-0000-0000-0000-000000093b04', '9001-93-01', 'SELECT'));
insert into k values ('w', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000093b05', '9001-93-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', null, 'OFICINA')::text);
select public.fn_plan_cobertura('00000000-0000-0000-0000-000000093b06', '9001-93-01', 'TOTAL');
reset role;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000093a3' where id = (select v from k where n = 'w')::bigint;
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad)
  select (select v from k where n = 'w')::bigint, e.id, 1 from public.equipos e where e.modelo = 'Modelo ficticio 9301';
insert into k select 'te', id::text from public.trabajo_equipos where trabajo_id = (select v from k where n = 'w')::bigint and equipo_id is not null;
select is((select cobertura from public.planes where id = '9001-93-01'), 'TOTAL', '4. Administración cambia la cobertura del plan');
select is((select cobertura from public.trabajos where id = (select v from k where n = 'w')::bigint), 'SELECT',
  '5. el trabajo se queda con la cobertura que tenía el plan al abrirlo (congelada)');

-- ===== Quién puede anotar =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a4');
set local role authenticated;
insert into k values ('b', pg_temp.marcar('00000000-0000-0000-0000-000000093c01', '09301002'));
insert into k values ('b_directo', pg_temp.intentar(format('insert into public.trabajo_piezas (trabajo_id, trabajo_equipo_id, articulo_id, modelo_pieza_id, cubierta, cargo, anotado_por) values (%s, %s, %s, 1, true, %L, %L)',
  (select v from k where n = 'w'), pg_temp.te(), pg_temp.art('09301002'), 'SIN_CARGO', '00000000-0000-0000-0000-0000000093a4')));
insert into k values ('b_ve', pg_temp.intentar(format('select count(*) from public.fn_trabajo_piezas_opciones(%s)', pg_temp.te())));
reset role;
select is((select v from k where n = 'b'), 'Ese trabajo no es tuyo', '6. un técnico no anota piezas en el trabajo de otro');
select isnt((select v from k where n = 'b_directo'), 'ok', '7. ni escribiendo directamente en la tabla');

-- ===== El técnico del trabajo anota =====
-- Coberturas del modelo aún sin definir: el trabajo tiene SELECT, pero no se decide si es cargo.
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('a0', pg_temp.marcar('00000000-0000-0000-0000-000000093c01', '09301002'));
insert into k values ('opc0', (select string_agg(codigo || ':' || coalesce(cubierta::text, 'pendiente'), ',' order by codigo) from public.fn_trabajo_piezas_opciones(pg_temp.te())));
reset role;
select is(pg_temp.pieza('09301002'), 'pendiente PENDIENTE_COBERTURA', '8. con las coberturas del modelo sin revisar, el cargo queda pendiente (ni cubierta ni cargo): nunca se cobra por defecto');
select is((select v from k where n = 'opc0'), '09301001:pendiente,09301002:pendiente,09301003:pendiente,09301004:pendiente',
  '8b. P1-3: antes de revisar las coberturas del modelo, las opciones dicen «pendiente», no «no cubierta»');

select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('tec_def', pg_temp.intentar(format('select public.fn_modelo_cobertura_definida(%L, %s, true)', '00000000-0000-0000-0000-000000093b08', pg_temp.modelo())));
reset role;
select is((select v from k where n = 'tec_def'), 'Solo oficina y administración definen las coberturas de un modelo', '9. el técnico no declara las coberturas');
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
select public.fn_modelo_cobertura_definida('00000000-0000-0000-0000-000000093b09', pg_temp.modelo(), true);
reset role;

select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('opc', (select string_agg(codigo || ':' || cubierta, ',' order by codigo) from public.fn_trabajo_piezas_opciones(pg_temp.te())));
insert into k values ('a1', pg_temp.marcar('00000000-0000-0000-0000-000000093c02', '09301001', 1));
insert into k values ('a1bis', pg_temp.intentar(format('select public.fn_trabajo_pieza_marcar(%L, %s, %s, 1)', '00000000-0000-0000-0000-000000093c02', pg_temp.te(), pg_temp.art('09301001'))));
insert into k values ('a3', pg_temp.marcar('00000000-0000-0000-0000-000000093c04', '09301003'));
insert into k values ('a_dup', pg_temp.marcar('00000000-0000-0000-0000-000000093c05', '09301001'));
insert into k values ('a_fuera', pg_temp.marcar('00000000-0000-0000-0000-000000093c06', '09301099'));
insert into k values ('a_ve', (select count(*)::text from public.trabajo_piezas));
reset role;
select is((select v from k where n = 'opc'), '09301001:true,09301002:false,09301003:false,09301004:false',
  '10. el técnico ve las piezas del modelo (sin los servicios) y si la cobertura SELECT del trabajo las cubre');
select is((select v from k where n = 'a1'), 'ok', '11. el técnico del trabajo anota una pieza cambiada (1 de las 2 lámparas)');
select is(pg_temp.pieza('09301001'), 'true SIN_CARGO', '12. cubierta por la cobertura SELECT: sin cargo');
select is((select cantidad from public.trabajo_piezas where articulo_id = pg_temp.art('09301001')), 1::smallint, '13. con la cantidad que dice el técnico');
select is((select count(*)::int from public.trabajo_piezas where articulo_id = pg_temp.art('09301001')), 1, '14. reintentar con la misma clave no la anota dos veces');
select is(pg_temp.pieza('09301003'), 'false POR_REVISAR', '15. no cubierta por SELECT: es cargo, queda «por revisar» para la oficina');
select is((select count(*)::int from public.pedido_lineas), 0, '16. y no se escribe nada en el pedido');
select is((select v from k where n = 'a_dup'), 'Esa pieza ya está anotada en este equipo', '17. una pieza ya anotada no se repite');
select isnt((select v from k where n = 'a_fuera'), 'ok', '18. una pieza que no está en el escandallo del modelo no se anota');
select is((select v from k where n = 'a_ve'), '3', '19. el técnico ve las piezas de su trabajo');

-- ===== Quitar =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('q3', pg_temp.intentar(format('select public.fn_trabajo_pieza_quitar(%L, %s)', '00000000-0000-0000-0000-000000093d01',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301003') and baja_en is null))));
reset role;
select is((select v from k where n = 'q3'), 'ok', '20. el técnico quita una pieza anotada por error');
select is((select count(*)::int || ' ' || bool_and(baja_en is not null) from public.trabajo_piezas where articulo_id = pg_temp.art('09301003')), '1 true',
  '21. no se borra: queda de baja');

-- ===== Cambiar el escandallo no cambia lo anotado, ni lo esconde =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a2');
set local role authenticated;
select public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000093b07', pg_temp.modelo(),
  jsonb_build_array(
    jsonb_build_object('articulo_id', pg_temp.art('09301001'), 'cantidad', 2, 'cubre_total', true, 'cubre_select', false),
    jsonb_build_object('articulo_id', pg_temp.art('09301003'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301004'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301005'), 'cubre_total', true, 'cubre_select', true)));
reset role;
select is((select count(*)::int from public.modelo_piezas where modelo_id = pg_temp.modelo() and articulo_id = pg_temp.art('09301001')), 2,
  '22. cambiar qué cubre SELECT crea una versión nueva de la fila (la anterior queda de baja)');
select is(pg_temp.pieza('09301001'), 'true SIN_CARGO', '23. y la pieza ya anotada conserva la cobertura con la que se anotó');
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('opc2', (select string_agg(codigo || ':' || en_escandallo || ':' || coalesce(cargo, '-'), ',' order by en_escandallo desc, codigo) from public.fn_trabajo_piezas_opciones(pg_temp.te())));
reset role;
select is((select v from k where n = 'opc2'), '09301001:true:SIN_CARGO,09301003:true:-,09301004:true:-,09301002:false:PENDIENTE_COBERTURA',
  '24. la carcasa, retirada del escandallo, sigue visible en el trabajo porque está anotada');

-- ===== P1-1 (2.ª vuelta): cambiar qué cubre cada modalidad quita la marca de «coberturas revisadas» =====
select is((select cobertura_definida_en is null from public.modelos_equipos where id = pg_temp.modelo()), true,
  '25. al cambiar la cobertura SELECT de una pieza, el modelo vuelve a «coberturas sin revisar»');
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('a4', pg_temp.marcar('00000000-0000-0000-0000-000000093c07', '09301004'));
reset role;
select is(pg_temp.pieza('09301004'), 'pendiente PENDIENTE_COBERTURA', '26. y lo que se anote después queda pendiente, no se toma como revisado');
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
select public.fn_modelo_cobertura_definida('00000000-0000-0000-0000-000000093b10', pg_temp.modelo(), true);
select public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000093b11', pg_temp.modelo(),
  jsonb_build_array(
    jsonb_build_object('articulo_id', pg_temp.art('09301001'), 'cantidad', 3, 'cubre_total', true, 'cubre_select', false),
    jsonb_build_object('articulo_id', pg_temp.art('09301003'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301004'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301005'), 'cubre_total', true, 'cubre_select', true)));
reset role;
select is((select cobertura_definida_en is not null from public.modelos_equipos where id = pg_temp.modelo()), true,
  '27. cambiar solo la cantidad habitual no cambia las condiciones: sigue revisado');

-- ===== P1-2 (2.ª vuelta): la oficina deja constancia de qué hizo con cada cargo =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('r_tec', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L)', '00000000-0000-0000-0000-000000093e01',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002') and baja_en is null), 'EN_PEDIDO')));
reset role;
select is((select v from k where n = 'r_tec'), 'Solo oficina y administración revisan los cargos', '28. el técnico no revisa cargos');
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
insert into k values ('r_sin', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L)', '00000000-0000-0000-0000-000000093e02',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002') and baja_en is null), 'NO_SE_COBRA')));
insert into k values ('r_ok', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L)', '00000000-0000-0000-0000-000000093e03',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002') and baja_en is null), 'EN_PEDIDO')));
insert into k values ('r_otra', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000093e04',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002') and baja_en is null), 'NO_SE_COBRA', 'Otra vez')));
insert into k values ('r_cub', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L)', '00000000-0000-0000-0000-000000093e05',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301001') and baja_en is null), 'EN_PEDIDO')));
insert into k values ('r_no', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000093e06',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301004') and baja_en is null), 'NO_SE_COBRA', 'Garantía ficticia')));
reset role;
select is((select v from k where n = 'r_sin'), 'Explica por qué no se cobra', '29. «no se cobra» exige el motivo');
select is((select revision || ' ' || (revisada_por = '00000000-0000-0000-0000-0000000093a1')::text from public.trabajo_piezas
           where articulo_id = pg_temp.art('09301002') and baja_en is null), 'EN_PEDIDO true',
  '30. «ya está en el pedido» queda anotado, con quién y cuándo');
select is((select v from k where n = 'r_otra'), 'Ese cargo ya está revisado', '31. un cargo revisado no se vuelve a revisar (no invita a cobrarlo dos veces)');
select is((select v from k where n = 'r_cub'), 'Esa pieza está cubierta: no hay cargo que revisar', '32. una pieza cubierta no tiene cargo que revisar');
select is((select revision || ' ' || revision_nota from public.trabajo_piezas where articulo_id = pg_temp.art('09301004') and baja_en is null),
  'NO_SE_COBRA Garantía ficticia', '33. «no se cobra», con su motivo');
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('q_rev', pg_temp.intentar(format('select public.fn_trabajo_pieza_quitar(%L, %s)', '00000000-0000-0000-0000-000000093d02',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002') and baja_en is null))));
reset role;
select is((select v from k where n = 'q_rev'), 'La oficina ya ha revisado el cargo de esa pieza: pídele que la corrija',
  '34. una pieza con el cargo ya revisado no la quita el técnico');
-- ===== P1-1 (3.ª vuelta): cargos de un trabajo ya cerrado; sin reabrirlo, la oficina anota la referencia del pedido de Líder =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('a3b', pg_temp.marcar('00000000-0000-0000-0000-000000093c08', '09301003'));
reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n = 'w')::bigint;
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
insert into k values ('c_sin', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L)', '00000000-0000-0000-0000-000000093e07',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301003') and baja_en is null), 'EN_PEDIDO')));
insert into k values ('c_con', pg_temp.intentar(format('select public.fn_trabajo_pieza_revisar(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000093e08',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301003') and baja_en is null), 'EN_PEDIDO', 'Pedido ficticio 9001-001')));
reset role;
select is((select v from k where n = 'c_sin'), 'El trabajo ya está cerrado: indica la referencia del pedido de Líder en el que has pasado el cargo',
  '35. con el trabajo cerrado, «ya está en el pedido» exige la referencia del pedido de Líder');
select is((select v from k where n = 'c_con'), 'ok', '36. con la referencia, el cargo de un trabajo cerrado se resuelve sin reabrirlo');
select is((select revision || ' ' || revision_nota from public.trabajo_piezas where articulo_id = pg_temp.art('09301003') and baja_en is null),
  'EN_PEDIDO Pedido ficticio 9001-001', '37. y queda la referencia, con quién y cuándo');
-- ===== P1 de Codex (21/12): «Rectificar» la fila del equipo conserva las piezas anotadas =====
update public.trabajos set estado = 'ABIERTO', cerrado_en = null where id = (select v from k where n = 'w')::bigint;
insert into k select 'n_antes', count(*)::text from public.trabajo_piezas where trabajo_equipo_id = pg_temp.te() and baja_en is null;
select public.fn_rectificar('00000000-0000-0000-0000-000000093f01'::uuid, 'trabajo_equipos', pg_temp.te(),
  'Rectificación ficticia', 'EN_TALLER', '00000000-0000-0000-0000-0000000093a1'::uuid);
insert into k select 'te_nueva', r.sustituto_id::text from public.rectificaciones r
  where r.tabla = 'trabajo_equipos' and r.registro_id = pg_temp.te();
insert into k select 'te_vieja', v from k where n = 'te';
update k set v = (select v from k where n = 'te_nueva') where n = 'te';
select is((select count(*)::text from public.trabajo_piezas where trabajo_equipo_id = pg_temp.te() and baja_en is null),
  (select v from k where n = 'n_antes'), '38. al rectificar, las piezas vigentes pasan a la fila nueva del equipo');
select is((select count(*) from public.trabajo_piezas where trabajo_equipo_id = (select v from k where n = 'te_vieja')::bigint and baja_en is null),
  0::bigint, '39. y no quedan piezas vigentes colgando de la fila anulada');
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('re_marca', pg_temp.marcar('00000000-0000-0000-0000-000000093c09', '09301003'));
reset role;
select is((select v from k where n = 're_marca'), 'Esa pieza ya está anotada en este equipo',
  '40. volver a marcar tras rectificar no crea otra anotación ni otro cargo');

select * from finish();
rollback;
