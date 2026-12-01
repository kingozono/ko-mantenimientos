-- Encargo #40 · Zonas y códigos postales. Solo datos ficticios (cliente 9001, zonas 99.x).
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, estado_direccion)
select id, n, e from public.clientes, (values ('01', 'CONFIRMADA'), ('02', 'POR CONFIRMAR'), ('03', 'SIN DIRECCION'), ('04', 'CONFIRMADA')) as v(n, e);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD' from public.centros;

create function pg_temp.arbol() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('codigo', '99', 'nombre', 'Provincia ficticia', 'codigo_padre', null, 'nivel', 1),
    jsonb_build_object('codigo', '99.01', 'nombre', 'Sector ficticio', 'codigo_padre', '99', 'nivel', 2),
    jsonb_build_object('codigo', '99.01.01', 'nombre', 'Zona ficticia', 'codigo_padre', '99.01', 'nivel', 3,
                       'codigos_postales', array['99001', '99002']))
$$;
create function pg_temp.centros() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('codigo_erp', '9001', 'numero', '01', 'zona_codigo', '99.01.01', 'zona_estado', 'CONFIRMADA'),
    jsonb_build_object('codigo_erp', '9001', 'numero', '02', 'zona_codigo', '99.01', 'zona_estado', 'PROPUESTA'),
    jsonb_build_object('codigo_erp', '9001', 'numero', '04', 'zona_codigo', '99.01.01', 'zona_estado', 'REVISAR'))
$$;

select is(migracion.fn_cargar_zonas(jsonb_build_object('zonas', pg_temp.arbol())) -> 'zonas',
  '{"nuevas": 3, "actualizadas": 0}'::jsonb, '1. carga el árbol (padres antes que hijos)');
select is((select codigos_postales from public.zonas where codigo = '99.01.01'), array['99001', '99002'],
  '2. la zona guarda sus códigos postales');
select is(migracion.fn_cargar_zonas(jsonb_build_object('centros', pg_temp.centros())) -> 'centros',
  '{"zona_actualizada": 3}'::jsonb, '3. asigna la zona a los centros');
select is(migracion.fn_cargar_zonas(jsonb_build_object('zonas', pg_temp.arbol(), 'centros', pg_temp.centros())),
  '{"zonas": {"nuevas": 0, "actualizadas": 0}, "centros": {"zona_actualizada": 0}, "respetados_app": 0}'::jsonb,
  '4. repetir no cambia nada');
select throws_ok($$ select migracion.fn_cargar_zonas(jsonb_build_object('zonas', jsonb_build_array(
    jsonb_build_object('codigo', '99.02', 'nombre', 'x', 'codigo_padre', '98', 'nivel', 2)))) $$,
  'P0001', 'Hay zonas con código, nivel o padre incoherentes', '5. padre incoherente: error');
select throws_ok($$ select migracion.fn_cargar_zonas(jsonb_build_object('centros', jsonb_build_array(
    jsonb_build_object('codigo_erp', '9001', 'numero', '01', 'zona_codigo', '99.09')))) $$,
  'P0001', 'Hay centros con una zona que no está en el árbol', '6. zona inexistente: error');
select is((select array_agg(numero order by numero) from public.v_centros_revisar), array['02', '03', '04'],
  '7. a revisar: dirección por confirmar (02), sin dirección (03) y zona a revisar (04)');
select is((select motivos from public.v_centros_revisar where numero = '04'), array['ZONA A REVISAR'],
  '8. con su motivo');
select is((select planes from public.v_centros_revisar where numero = '02'), array['9001-02-01'],
  '9. y sus planes');
-- Lotes sin información de zona (formato anterior, hoja ausente o código no válido): se conserva
select is(migracion.fn_cargar_zonas(jsonb_build_object('centros', jsonb_build_array(
    jsonb_build_object('codigo_erp', '9001', 'numero', '01'),
    jsonb_build_object('codigo_erp', '9001', 'numero', '02', 'zona_codigo', null, 'zona_estado', null)))) -> 'centros',
  '{"zona_actualizada": 0}'::jsonb, '11. un lote sin zona no toca nada');
select is((select zona_codigo || ' ' || zona_estado from public.centros where numero = '01'), '99.01.01 CONFIRMADA',
  '12. la zona confirmada se conserva');
select is(migracion.fn_cargar_zonas(jsonb_build_object('centros', jsonb_build_array(
    jsonb_build_object('codigo_erp', '9001', 'numero', '04', 'zona_quitar', true)))) -> 'centros',
  '{"zona_actualizada": 1}'::jsonb, '13a. quitar una zona es explícito');
select is((select zona_codigo from public.centros where numero = '04'), null, '13b. y la quita');

-- Recarga parcial del árbol: sin «codigos_postales» se conservan; con lista vacía explícita se quitan
select is(migracion.fn_cargar_zonas(jsonb_build_object('zonas', jsonb_build_array(
    jsonb_build_object('codigo', '99', 'nombre', 'Provincia ficticia', 'codigo_padre', null, 'nivel', 1),
    jsonb_build_object('codigo', '99.01', 'nombre', 'Sector ficticio', 'codigo_padre', '99', 'nivel', 2),
    jsonb_build_object('codigo', '99.01.01', 'nombre', 'Zona ficticia', 'codigo_padre', '99.01', 'nivel', 3)))) -> 'zonas',
  '{"nuevas": 0, "actualizadas": 0}'::jsonb, '14. árbol sin CP (hoja de CP no leída): no cambia nada');
select is((select codigos_postales from public.zonas where codigo = '99.01.01'), array['99001', '99002'],
  '15. los CP ya cargados se conservan');

-- Cambio de zona sin estado: no hereda la confirmación anterior
select is(migracion.fn_cargar_zonas(jsonb_build_object('centros', jsonb_build_array(
    jsonb_build_object('codigo_erp', '9001', 'numero', '01', 'zona_codigo', '99.01')))) -> 'centros',
  '{"zona_actualizada": 1}'::jsonb, '16. centro confirmado que cambia de zona sin estado');
select is((select zona_codigo || ' ' || zona_estado from public.centros where numero = '01'), '99.01 REVISAR',
  '17. la zona nueva queda REVISAR, no CONFIRMADA');

select ok(not has_function_privilege('authenticated', 'migracion.fn_cargar_zonas(jsonb)', 'execute')
          and has_table_privilege('authenticated', 'public.v_centros_revisar', 'select')
          and not has_table_privilege('anon', 'public.v_centros_revisar', 'select'),
  '10. la carga solo por conexión directa; la lista la lee la app; anon no');

select * from finish();
rollback;
