-- Encargo #39 · Correcciones de dirección con historial. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000d3');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000000d3', 'Administración', 'administracion');

-- Carga «del Excel» con tres situaciones: envío del ERP (01), corregida a mano (02) y sin dirección (03)
create function pg_temp.carga(p_dir01 text, p_proc01 text default 'ENVIO_LIDER') returns jsonb language sql as $$
  select migracion.fn_cargar_excel(jsonb_build_object(
    'clientes', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'nombre', 'Cliente ficticio')),
    'centros', jsonb_build_array(
      jsonb_build_object('codigo_erp', '9001', 'numero', '01', 'direccion', p_dir01, 'codigo_postal', '00001',
        'poblacion', 'Municipio ficticio', 'estado_direccion', 'CONFIRMADA', 'procedencia', p_proc01,
        'correccion', jsonb_build_object('direccion', p_dir01, 'codigo_postal', '00011', 'poblacion', 'Municipio ficticio')),
      jsonb_build_object('codigo_erp', '9001', 'numero', '02', 'direccion', 'Calle Corregida 02', 'codigo_postal', '00002',
        'estado_direccion', 'CONFIRMADA', 'procedencia', 'MANUAL',
        'correccion', jsonb_build_object('direccion', 'Calle Corregida 02', 'codigo_postal', '00002')),
      jsonb_build_object('codigo_erp', '9001', 'numero', '03', 'estado_direccion', 'SIN DIRECCION')),
    'planes', jsonb_build_array(
      jsonb_build_object('id', '9001-01-01', 'periodicidad_meses', 12, 'nivel_detalle', 'SIN_CANTIDAD'),
      jsonb_build_object('id', '9001-02-01', 'periodicidad_meses', 12, 'nivel_detalle', 'SIN_CANTIDAD'),
      jsonb_build_object('id', '9001-03-01', 'periodicidad_meses', 12, 'nivel_detalle', 'SIN_CANTIDAD')),
    'servicios', '[]'::jsonb))
$$;
create function pg_temp.centro(p text) returns bigint language sql as
  $$ select id from public.centros where numero = p $$;
create function pg_temp.vigente(p text, p_campo text) returns text language sql as
  $$ select procedencia || ':' || valor from public.correcciones_centro
     where centro_id = pg_temp.centro(p) and campo = p_campo and estado = 'VIGENTE' $$;

select is((pg_temp.carga('Calle Envío 01') -> 'correcciones' ->> 'nuevas')::int, 5,
  '1. primera carga: 3 correcciones del envío (01) y 2 a mano (02); ninguna sin dirección (03)');
select is(pg_temp.vigente('01', 'direccion'), 'ENVIO_LIDER:Calle Envío 01', '2. procedencia ENVIO_LIDER');
select is(pg_temp.vigente('02', 'codigo_postal'), 'MANUAL:00002', '3. procedencia MANUAL (corregida a mano en el Excel)');
select is((select codigo_postal from public.centros where numero = '01'), '00011',
  '3b. centros usa el valor de la corrección importada (no la columna CP general)');
select is((select estado_direccion from public.centros where numero = '03'), 'SIN DIRECCION', '4. estado de la dirección');
select is((select count(*)::int from public.correcciones_centro where centro_id = pg_temp.centro('03')), 0,
  '5. sin dirección: ninguna corrección');
select is(pg_temp.carga('Calle Envío 01') -> 'correcciones', '{"nuevas": 0, "sustituidas": 0, "respetadas_app": 0}'::jsonb,
  '6. repetir la carga no cambia nada');

-- El Excel cambia la dirección del envío: la anterior queda en el historial
select is((pg_temp.carga('Calle Envío 01 bis') -> 'correcciones' ->> 'sustituidas')::int, 1, '7. cambio en el Excel: 1 sustituida');
select is((select count(*)::int from public.correcciones_centro
            where centro_id = pg_temp.centro('01') and campo = 'direccion'), 2, '8. historial: la anterior se conserva');

-- Administración corrige la dirección en la app (como authenticated; desde #108, con fn_dato_editar)
create temp table k (n text primary key, v text);
grant all on k to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","role":"authenticated"}', true);
select public.fn_dato_editar('00000000-0000-0000-0000-00000000d301', 'centros', pg_temp.centro('01')::text,
  '{"direccion": "Calle Buena 01"}', jsonb_build_object('direccion', (select direccion from public.centros where numero = '01')));
select public.fn_dato_editar('00000000-0000-0000-0000-00000000d302', 'centros', pg_temp.centro('02')::text,
  '{"telefono": null}', jsonb_build_object('telefono', (select telefono from public.centros where numero = '02')));
reset role;
select is((select procedencia || ':' || valor || ':' || autor::text from public.correcciones_centro
            where centro_id = pg_temp.centro('01') and campo = 'direccion' and estado = 'VIGENTE'),
          'MANUAL:Calle Buena 01:00000000-0000-0000-0000-0000000000d3', '9. cambio en la app: corrección MANUAL con su autor');
select is((select count(*)::int from public.correcciones_centro
            where centro_id = pg_temp.centro('01') and campo = 'direccion' and estado = 'SUSTITUIDA'), 2,
          '10. la del Excel pasa a SUSTITUIDA');

-- Se recarga el Excel con otra dirección: la de la app manda
select is((pg_temp.carga('Calle Excel Vieja 01') -> 'correcciones' ->> 'respetadas_app')::int, 1,
  '11. la recarga respeta la corrección de dirección hecha en la app');
select is((select direccion from public.centros where numero = '01'), 'Calle Buena 01',
  '12. la recarga no pisa la dirección corregida en la app');
select is((select codigo_postal from public.centros where numero = '01'), '00011',
  '13. los campos sin corrección de la app se cargan del Excel, con el valor de la corrección importada');
select is((select coalesce(telefono, '') from public.centros where numero = '02'), '',
  '14. un dato vaciado en la app no vuelve con la recarga');

select throws_ok($$ select pg_temp.carga('x', 'OTRA') $$, 'P0001', 'Procedencia de dirección desconocida: OTRA',
  '15. procedencia desconocida: error');
select ok(not has_function_privilege('authenticated', 'migracion.fn_campo_protegido(bigint, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.fn_centro_registrar_correccion()', 'execute'),
  '16. funciones internas: no ejecutables por authenticated');

select * from finish();
rollback;
