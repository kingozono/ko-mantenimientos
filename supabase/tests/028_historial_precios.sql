-- Encargo #38 · Historial de líneas de albarán del ERP como segundo origen del precio.
-- Solo datos ficticios (cliente 9001; una línea sin código de cliente para el caso «no está en KO-MTO»).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000028a1'), ('00000000-0000-0000-0000-0000000028a2');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000028a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000028a2', 'Técnico', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre, direccion, codigo_postal)
select id, n, 'Centro ficticio ' || n, d, cp from public.clientes,
  (values ('01', 'Calle Ficticia, 1', '00001'), ('02', 'Avda. Inventada 2', '00002')) v(n, d, cp);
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
  pg_temp.l('', '2025-08-01', 'A/5', 'ART-1', '1.0', '1.0', '0.0', '1.0', '', '')
) as j;

create temp table r (n text primary key, v jsonb);
insert into r select 'c1', migracion.fn_cargar_albaran_lineas((select j from lote));
insert into r select 'c2', migracion.fn_cargar_albaran_lineas((select j from lote));

select is((select v -> 'nuevas' from r where n = 'c1'), '5'::jsonb, '1. se cargan las líneas de clientes de KO-MTO (dos líneas iguales son dos)');
select is((select v -> 'sin_cliente_en_ko_mto' from r where n = 'c1'), '1'::jsonb, '2. una línea de un cliente que no está en KO-MTO no se carga');
select is((select v -> 'nuevas' from r where n = 'c2'), '0'::jsonb, '3. repetir la carga no duplica');
select is((select v -> 'ya_cargadas' from r where n = 'c2'), '5'::jsonb, '4. … y lo cuenta como ya cargado');
select is((select string_agg(albaran || ':' || coalesce(ce.numero, '-'), ',' order by a.id)
           from public.albaran_lineas_erp a left join public.centros ce on ce.id = a.centro_id),
  'A/1:01,A/2:02,A/2:02,A/3:-,A/4:01', '5. el centro sale por CP y dirección normalizada; sin dirección, sin centro');
select is((select pvp_centimos || '/' || dto_centesimas || '/' || neto_centimos from public.albaran_lineas_erp where albaran = 'A/2' limit 1),
  '6000/1000/5400', '6. importes en céntimos y descuento × 100');

-- Propuesta: plan sin pedido en KO-MTO → artículos del cliente con el último precio del albarán
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a1","role":"authenticated"}', true);
create temp table p1 as select * from public.fn_pedido_lineas_propuesta('9001-01-01');
reset role;
select is((select string_agg(referencia || ':' || pvp_centimos || ':' || precio_fecha || ':' || precio_origen || ':' || origen, ',' order by orden) from p1),
  'ART-1:5400:2025-06-01:ALBARAN:CLIENTE',
  '7. precio del albarán: el más reciente con cantidad y precio > 0, neto de descuento; abonos y ceros fuera');

-- Un pedido de KO-MTO más reciente manda sobre el albarán
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000028a1","role":"authenticated"}', true);
create temp table g as select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000028b1',
  '[{"plan_id":"9001-01-01","lineas":[{"referencia":"ART-1","descripcion":"Mantenimiento ficticio","cantidad_centesimas":200,"pvp_centimos":5800}]}]',
  current_date);
create temp table p2 as select * from public.fn_pedido_lineas_propuesta('9001-02-01');
create temp table p3 as select * from public.fn_pedido_lineas_propuesta('9001-01-01');
reset role;
select is((select pvp_centimos || ':' || precio_origen || ':' || precio_plan_id from p2), '5800:PEDIDO:9001-01-01',
  '8. un pedido de KO-MTO más reciente que el albarán da el precio');
select is((select string_agg(origen || ':' || cantidad_centesimas, ',') from p3), 'ULTIMO_PEDIDO_PLAN:200',
  '9. con pedido anterior en el plan: sus artículos y cantidades');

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
