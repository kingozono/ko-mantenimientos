-- #545 · Cobertura TOTAL/SELECT por modelo, cobertura del plan congelada en el trabajo, y piezas cambiadas que marca el
-- técnico (permiso aprobado el 20/12) con su cargo automático en el pedido. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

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
  select tp.cubierta::text || ' ' || tp.cargo || ' ' || coalesce(pl.pvp_centimos::text || '/' || pl.cantidad_centesimas || '/' || pl.anulada, '-')
  from public.trabajo_piezas tp left join public.pedido_lineas pl on pl.id = tp.pedido_linea_id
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
insert into k values ('esc', pg_temp.intentar(format('select public.fn_modelo_piezas_guardar(%L, %s, %L)', '00000000-0000-0000-0000-000000093b02', pg_temp.modelo(),
  jsonb_build_array(
    jsonb_build_object('articulo_id', pg_temp.art('09301001'), 'cantidad', 2, 'cubre_total', true, 'cubre_select', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301002'), 'cubre_total', false, 'cubre_select', false),
    jsonb_build_object('articulo_id', pg_temp.art('09301003'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301004'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301005'), 'cubre_total', true, 'cubre_select', true)))));
insert into k values ('ofi_plan', pg_temp.intentar($$select public.fn_plan_cobertura('00000000-0000-0000-0000-000000093b03', '9001-93-01', 'SELECT')$$));
reset role;
select is((select string_agg(nombre, ', ' order by orden) from public.coberturas), 'Cobertura TOTAL, Cobertura SELECT',
  '1. las dos coberturas, con su nombre nuevo');
select is((select v from k where n = 'esc'), 'ok', '2. la oficina marca qué cubre cada modalidad en el escandallo del modelo');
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
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('opc', (select string_agg(codigo || ':' || cubierta, ',') from public.fn_trabajo_piezas_opciones(pg_temp.te())));
insert into k values ('a1', pg_temp.marcar('00000000-0000-0000-0000-000000093c02', '09301001', 2));
insert into k values ('a1bis', pg_temp.intentar(format('select public.fn_trabajo_pieza_marcar(%L, %s, %s, 2)', '00000000-0000-0000-0000-000000093c02', pg_temp.te(), pg_temp.art('09301001'))));
insert into k values ('a2', pg_temp.marcar('00000000-0000-0000-0000-000000093c03', '09301002'));
insert into k values ('a3', pg_temp.marcar('00000000-0000-0000-0000-000000093c04', '09301003'));
insert into k values ('a_dup', pg_temp.marcar('00000000-0000-0000-0000-000000093c05', '09301001'));
insert into k values ('a_serv', pg_temp.marcar('00000000-0000-0000-0000-000000093c06', '09301099'));
insert into k values ('a_ve', (select count(*)::text from public.trabajo_piezas));
reset role;
select is((select v from k where n = 'opc'), '09301001:true,09301002:false,09301003:false,09301004:false',
  '8. el técnico ve las piezas del modelo de ese equipo (sin los servicios) y si la cobertura del trabajo las cubre');
select is((select v from k where n = 'a1'), 'ok', '9. el técnico del trabajo anota una pieza cambiada');
select is(pg_temp.pieza('09301001'), 'true SIN_CARGO -', '10. cubierta por la cobertura SELECT del trabajo: sin cargo, nada en el pedido');
select is((select count(*)::int from public.trabajo_piezas where articulo_id = pg_temp.art('09301001')), 1,
  '11. reintentar con la misma clave no la anota dos veces');
select is(pg_temp.pieza('09301002'), 'false EN_PEDIDO 5000/100/false', '12. no cubierta: se añade sola al pedido, con el PVP del catálogo');
select is((select referencia from public.pedido_lineas where id = (select pedido_linea_id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002'))),
  '09301002', '13. la línea del pedido lleva el código del artículo');
select is(pg_temp.pieza('09301003'), 'false PENDIENTE_PRECIO -', '14. sin precio en el catálogo: queda pendiente para la oficina, no se inventa un precio');
select is((select v from k where n = 'a_dup'), 'Esa pieza ya está anotada en este equipo', '15. una pieza ya anotada no se repite');
select isnt((select v from k where n = 'a_serv'), 'ok', '16. una pieza que no está en el escandallo del modelo no se anota');
select is((select v from k where n = 'a_ve'), '3', '17. el técnico ve las piezas de su trabajo');

-- ===== Quitar =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('q2', pg_temp.intentar(format('select public.fn_trabajo_pieza_quitar(%L, %s)', '00000000-0000-0000-0000-000000093d01',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301002') and baja_en is null))));
reset role;
select is((select v from k where n = 'q2'), 'ok', '18. el técnico quita una pieza anotada por error');
select is((select count(*)::int || ' ' || bool_and(baja_en is not null) from public.trabajo_piezas where articulo_id = pg_temp.art('09301002')), '1 true',
  '19. no se borra: queda de baja');
select is((select anulada from public.pedido_lineas where referencia = '09301002'), true, '20. y su línea del pedido queda anulada (no borrada)');

-- ===== Pedido ya enviado a Líder =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('i1', pg_temp.marcar('00000000-0000-0000-0000-000000093c07', '09301004'));
reset role;
insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids, estado) values ('pedidos_ficticio_9301.txt', array[(select v from k where n = 'w')::bigint], 'GENERADO');
select pg_temp.como('00000000-0000-0000-0000-0000000093a3');
set local role authenticated;
insert into k values ('c2', pg_temp.marcar('00000000-0000-0000-0000-000000093c08', '09301002'));
insert into k values ('q4', pg_temp.intentar(format('select public.fn_trabajo_pieza_quitar(%L, %s)', '00000000-0000-0000-0000-000000093d02',
  (select id from public.trabajo_piezas where articulo_id = pg_temp.art('09301004') and baja_en is null))));
reset role;
select is(pg_temp.pieza('09301002'), 'false PENDIENTE_PEDIDO_ENVIADO -', '21. con el pedido ya enviado, el cargo queda pendiente para la oficina');
select is((select v from k where n = 'q4'), 'El cargo de esa pieza ya salió en el pedido enviado a Líder: lo corrige la oficina',
  '22. y una pieza con cargo ya enviado no se quita desde la app');

-- ===== Cambiar la cobertura del escandallo no cambia lo anotado =====
select pg_temp.como('00000000-0000-0000-0000-0000000093a1');
set local role authenticated;
select public.fn_modelo_piezas_guardar('00000000-0000-0000-0000-000000093b07', pg_temp.modelo(),
  jsonb_build_array(
    jsonb_build_object('articulo_id', pg_temp.art('09301001'), 'cantidad', 2, 'cubre_total', true, 'cubre_select', false),
    jsonb_build_object('articulo_id', pg_temp.art('09301002')),
    jsonb_build_object('articulo_id', pg_temp.art('09301003'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301004'), 'cubre_total', true),
    jsonb_build_object('articulo_id', pg_temp.art('09301005'), 'cubre_total', true, 'cubre_select', true)));
reset role;
select is((select count(*)::int from public.modelo_piezas where modelo_id = pg_temp.modelo() and articulo_id = pg_temp.art('09301001')), 2,
  '23. cambiar qué cubre SELECT crea una versión nueva de la fila (la anterior queda de baja)');
select is(pg_temp.pieza('09301001'), 'true SIN_CARGO -', '24. y la pieza ya anotada conserva la cobertura con la que se anotó');

select * from finish();
rollback;
