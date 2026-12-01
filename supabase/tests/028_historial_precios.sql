-- Encargo #38 · Historial de líneas de albarán del ERP como segundo origen del precio.
-- Solo datos ficticios (cliente 9001; una línea sin código de cliente para el caso «no está en KO-MTO»).
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000028a1'), ('00000000-0000-0000-0000-0000000028a2');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000028a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000028a2', 'Técnico', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre, direccion, codigo_postal)
select id, n, 'Centro ficticio ' || n, d, cp from public.clientes,
  (values ('01', 'Calle Ficticia, 1', '00001'), ('02', 'Avda. Inventada 2', '00002'), ('03', 'Plaza Ficticia 3', '00003'), ('04', 'Plaza Ficticia 4', '00004')) v(n, d, cp);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD' from public.centros;

create function pg_temp.l(p_cli text, p_fecha text, p_alb text, p_ref text, p_cant text, p_pvp text, p_dto text,
                          p_neto text, p_dir text, p_cp text) returns jsonb language sql as $$
  select jsonb_build_object('cliente', p_cli, 'fecha', p_fecha, 'albaran', p_alb, 'referencia', p_ref,
    'descripcion', 'Mantenimiento ficticio', 'cantidad', p_cant, 'pvp', p_pvp, 'dto', p_dto, 'neto', p_neto,
    'direccion', p_dir, 'cp', p_cp, 'poblacion', 'Municipio ficticio', 'provincia', 'Bizkaia') $$;

create temp table lote as select jsonb_build_array(
  pg_temp.l('9001', '2025-03-01', 'A/1', 'ART-1', '2.0', '50.0', '0.0', '100.0', 'CALLE FICTICIA 1', '00001'),
  pg_temp.l('9001', '2025-06-01', 'A/2', 'ART-1', '1.0', '60.0', '10.0', '54.0', 'Avda Inventada, 2', '00002'),
  pg_temp.l('9001', '2025-06-01', 'A/2', 'ART-1', '1.0', '60.0', '10.0', '54.0', 'Avda Inventada, 2', '00002'),
  pg_temp.l('9001', '2025-07-01', 'A/3', 'ART-1', '-1.0', '60.0', '0.0', '-60.0', '', ''),
  pg_temp.l('9001', '2025-08-01', 'A/4', 'ART-2', '0.0', '0.0', '0.0', '0.0', 'Calle Ficticia 1', '00001'),
  pg_temp.l('', '2025-08-01', 'A/5', 'ART-1', '1.0', '1.0', '0.0', '1.0', '', ''),
  -- Bonificada al 100 %: precio neto 0, no cuenta para la propuesta
  pg_temp.l('9001', '2025-09-01', 'A/6', 'ART-1', '1.0', '60.0', '100.0', '0.0', '', ''),
  -- PVP alto: no desborda al calcular el neto
  pg_temp.l('9001', '2025-09-01', 'A/7', 'ART-9', '1.0', '2500.0', '0.0', '2500.0', '', '')
) as j;

create temp table r (n text primary key, v jsonb);
insert into r select 'c1', migracion.fn_cargar_albaran_lineas((select j from lote));
insert into r select 'c2', migracion.fn_cargar_albaran_lineas((select j from lote));

select is((select v -> 'nuevas' from r where n = 'c1'), '7'::jsonb, '1. se cargan las líneas de clientes de KO-MTO (dos líneas iguales son dos)');
select is((select v -> 'sin_cliente_en_ko_mto' from r where n = 'c1'), '1'::jsonb, '2. una línea de un cliente que no está en KO-MTO no se carga');
select is((select v -> 'nuevas' from r where n = 'c2'), '0'::jsonb, '3. repetir la carga no duplica');
select is((select v -> 'ya_cargadas' from r where n = 'c2'), '7'::jsonb, '4. … y lo cuenta como ya cargado');
select is((select string_agg(albaran || ':' || coalesce(ce.numero, '-'), ',' order by a.id)
           from public.albaran_lineas_erp a left join public.centros ce on ce.id = a.centro_id),
  'A/1:01,A/2:02,A/2:02,A/3:-,A/4:01,A/6:-,A/7:-', '5. el centro sale por CP y dirección normalizada; sin dirección, sin centro');
select is((select pvp_centimos || '/' || dto_centesimas || '/' || neto_centimos from public.albaran_lineas_erp where albaran = 'A/2' limit 1),
  '6000/1000/5400', '6. importes en céntimos y descuento × 100');

-- Propuesta: plan sin pedido en KO-MTO → artículos del cliente con el último precio del albarán
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a1","role":"authenticated"}', true);
create temp table p1 as select * from public.fn_pedido_lineas_propuesta('9001-01-01');
reset role;
select is((select string_agg(referencia || ':' || pvp_centimos || ':' || precio_fecha || ':' || precio_origen || ':' || origen, ',' order by referencia) from p1),
  'ART-1:5400:2025-06-01:ALBARAN:CLIENTE,ART-9:250000:2025-09-01:ALBARAN:CLIENTE',
  '7. precio del albarán: el más reciente con precio neto > 0 (abonos, ceros y bonificadas fuera), sin desbordar');

-- Un pedido de KO-MTO más reciente manda sobre el albarán
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a1","role":"authenticated"}', true);
create temp table g as select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000028b1',
  '[{"plan_id":"9001-01-01","lineas":[{"referencia":"ART-1","descripcion":"Mantenimiento ficticio","cantidad_centesimas":200,"pvp_centimos":5800}]}]',
  current_date);
create temp table p2 as select * from public.fn_pedido_lineas_propuesta('9001-02-01');
create temp table p3 as select * from public.fn_pedido_lineas_propuesta('9001-01-01');
reset role;
select is((select pvp_centimos || ':' || precio_origen || ':' || precio_plan_id from p2 where referencia = 'ART-1'), '5800:PEDIDO:9001-01-01',
  '8. un pedido de KO-MTO más reciente que el albarán da el precio');
select is((select string_agg(origen || ':' || cantidad_centesimas, ',') from p3), 'ULTIMO_PEDIDO_PLAN:200',
  '9. con pedido anterior en el plan: sus artículos y cantidades');

-- Un albarán posterior al pedido no desplaza el precio fijado en KO-MTO (revisión de #132)
insert into r select 'c3', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('9001', (current_date + 1)::text, 'A/8', 'ART-1', '1.0', '40.0', '0.0', '40.0', '', '')));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a1","role":"authenticated"}', true);
create temp table p4 as select * from public.fn_pedido_lineas_propuesta('9001-02-01');
reset role;
select is((select pvp_centimos || ':' || precio_origen from p4 where referencia = 'ART-1'), '5800:PEDIDO',
  '13. un albarán posterior no desplaza el precio del último pedido de KO-MTO');

-- Lotes: dos líneas idénticas en lotes distintos, con su aparición de la exportación completa
insert into r select 'b1', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('9001', '2025-10-01', 'A/9', 'ART-3', '1.0', '10.0', '0.0', '10.0', '', '') || '{"aparicion": 1}'));
insert into r select 'b2', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('9001', '2025-10-01', 'A/9', 'ART-3', '1.0', '10.0', '0.0', '10.0', '', '') || '{"aparicion": 2}'));
insert into r select 'b1bis', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('9001', '2025-10-01', 'A/9', 'ART-3', '1.0', '10.0', '0.0', '10.0', '', '') || '{"aparicion": 1}'));
insert into r select 'b2bis', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('9001', '2025-10-01', 'A/9', 'ART-3', '1.0', '10.0', '0.0', '10.0', '', '') || '{"aparicion": 2}'));
select is((select count(*)::int from public.albaran_lineas_erp where albaran = 'A/9'), 2,
  '14. dos líneas idénticas en lotes distintos se cargan las dos');
select is((select (v ->> 'nuevas') from r where n = 'b1bis') || (select (v ->> 'nuevas') from r where n = 'b2bis'), '00',
  '15. repetir los dos lotes no añade nada');
select is((select v from r where n = 'c3') -> 'nuevas', '1'::jsonb, '16. la carga suelta de un albarán nuevo entra');
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $f$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
select is(pg_temp.intentar($$select migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('9001', '2025-11-01', 'A/10', 'ART-3', '1.0', '10.0', '0.0', '10.0', '', '') || '{"aparicion": 1}',
  pg_temp.l('9001', '2025-11-01', 'A/10', 'ART-3', '1.0', '10.0', '0.0', '10.0', '', '') || '{"aparicion": 1}'))$$),
  'Hay líneas repetidas con la misma aparición: revisa la numeración del lote',
  '17. una numeración de apariciones mal hecha se rechaza');

-- Dos pedidos del mismo cliente en un lote (mismo creado_en): manda la última línea (revisión de #132)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a1","role":"authenticated"}', true);
create temp table g2 as select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000028b2',
  '[{"plan_id":"9001-02-01","lineas":[{"referencia":"ART-5","cantidad_centesimas":100,"pvp_centimos":1000}]},
    {"plan_id":"9001-03-01","lineas":[{"referencia":"ART-5","cantidad_centesimas":100,"pvp_centimos":2000}]}]',
  current_date);
create temp table p5 as select * from public.fn_pedido_lineas_propuesta('9001-04-01');
reset role;
select is((select pvp_centimos from p5 where referencia = 'ART-5'), 2000,
  '18. empate de fecha dentro de un lote: manda la línea guardada la última');

-- Permisos
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a2","role":"authenticated"}', true);
create temp table t_ve as select count(*)::int as n from public.albaran_lineas_erp;
reset role;
select is((select n from t_ve), 0, '10. el técnico no ve el historial de precios');
select ok(not has_function_privilege('authenticated', 'migracion.fn_cargar_albaran_lineas(jsonb)', 'execute'),
  '11. la app no puede cargar líneas');
select ok(not has_table_privilege('authenticated', 'public.albaran_lineas_erp', 'insert'), '12. nadie escribe directamente');

select * from finish();
rollback;
