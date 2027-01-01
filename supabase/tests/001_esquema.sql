-- Encargo #5 · Esquema: 20 tablas, RLS, anónimos sin permisos y restricciones clave.
-- Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
-- Una comprobación de RLS por tabla y 12 más: así dos ramas que añaden tablas no se pisan el número.
select plan(12 + (select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'));

-- 1. Todas las tablas del esquema
select tables_are(
  'public',
  array[
    'usuarios', 'zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos',
    'plan_equipos', 'trabajos', 'trabajo_alcance', 'trabajo_equipos', 'servicios', 'albaranes',
    'salidas', 'paradas', 'rectificaciones', 'eventos', 'conflictos', 'fotos', 'pedidos_ficheros',
    'avisos', 'pedido_lineas', 'albaran_lineas_erp', 'rutas_consultas', 'pedido_borradores',
    'modelos_equipos', 'equipos_revision', 'equipos_configuraciones', 'equipos_mediciones',
    'centros_planos', 'centros_notas_oficina', 'ajustes_empresa', 'plan_ciclo_decisiones', 'plan_periodicidad_cambios',
    'pegatinas_taller', 'justificantes', 'transportes', 'trabajo_tipos', 'trabajo_terminados', 'trabajo_urgencias',
    'fichaje_ajustes', 'fichaje_personas', 'fichajes', 'fichaje_correcciones',
    'articulos', 'modelo_piezas', 'coberturas', 'dias_no_laborables', 'trabajo_piezas', 'trabajo_diagnosticos', 'trabajos_por_confirmar', 'equipos_prestamos',
    'modelos_nombres', 'modelo_checks', 'modelo_check_lineas', 'trabajo_checks', 'trabajo_check_respuestas',
    'motivos_baja_equipo',
    'avisos_visita',
    'planes_borradores', 'planes_borradores_filas',
    'familias_articulos', 'grupos_articulos',
    'tipos_servicio',
    'coberturas_familias', 'coberturas_exclusiones', 'modelo_piezas_excepciones', 'trabajo_viajes_revisiones',
    'tarifa_grupos', 'tarifa_conceptos', 'tarifa_precios', 'plan_precios'
  ],
  'el esquema public contiene exactamente las tablas previstas'
);

-- 2–23. RLS activado en cada tabla
select ok(c.relrowsecurity, 'RLS activado en ' || c.relname)
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;

-- 22. Anónimos sin ningún permiso sobre las tablas
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon'),
  0,
  'anon no tiene permisos sobre ninguna tabla de public'
);

-- 23. Ninguna política para anónimos ni para todo el mundo: solo para usuarios con sesión (#17)
select is(
  (select count(*)::int from pg_policies
    where schemaname = 'public' and not (roles = array['authenticated']::name[])),
  0,
  'todas las políticas son solo para usuarios con sesión (ninguna para anon ni public)'
);

-- Datos ficticios mínimos
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre)
  select id, '01', 'Centro ficticio' from public.clientes where codigo_erp = '9001';

-- 24. ID de plan con formato cccc-cc-pp
select throws_ok(
  $$ insert into public.planes (id, centro_id) select '9001-1-1', id from public.centros limit 1 $$,
  '23514', null, 'un ID de plan mal formado se rechaza'
);
select lives_ok(
  $$ insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
     select '9001-01-04', id, 12, 'CANTIDAD', 3 from public.centros limit 1 $$,
  '25. un ID de plan correcto se acepta'
);

-- 26. Nivel CANTIDAD exige cantidad prevista
select throws_ok(
  $$ insert into public.planes (id, centro_id, nivel_detalle) select '9001-01-05', id, 'CANTIDAD' from public.centros limit 1 $$,
  '23514', null, 'nivel CANTIDAD sin cantidad prevista se rechaza'
);

-- 27. Un solo trabajo abierto por plan y tipo
insert into public.trabajos (plan_id, tipo) values ('9001-01-04', 'MANTENIMIENTO');
select throws_ok(
  $$ insert into public.trabajos (plan_id, tipo) values ('9001-01-04', 'MANTENIMIENTO') $$,
  '23505', null, 'no puede haber dos trabajos de mantenimiento abiertos en el mismo plan'
);

-- 28. trabajo_equipos: un equipo identificado cuenta 1; el bloque sin identificar puede contar n
select throws_ok(
  $$ insert into public.equipos (centro_id, modelo) select id, 'CAP-600' from public.centros limit 1;
     insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad)
     select t.id, e.id, 2 from public.trabajos t, public.equipos e limit 1 $$,
  '23514', null, 'un equipo identificado no puede tener cantidad 2'
);
select lives_ok(
  $$ insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion)
     select id, null, 2, 'RECOGIDO' from public.trabajos limit 1 $$,
  '29. un bloque de 2 equipos sin identificar se acepta'
);

-- 30. Un ajuste de alcance exige motivo
select throws_ok(
  $$ insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad)
     select id, 'AJUSTE', 'CANTIDAD', 2 from public.trabajos limit 1 $$,
  '23514', null, 'un ajuste de alcance sin motivo se rechaza'
);

-- 31. Un solo parcial vigente por trabajo (rectificar no lo duplica)
insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha)
  select '9001-01-04', id, 'MANTENIMIENTO', 'PARCIAL', date '2026-12-03' from public.trabajos limit 1;
select throws_ok(
  $$ insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha)
     select '9001-01-04', id, 'MANTENIMIENTO', 'PARCIAL', date '2026-12-05' from public.trabajos limit 1 $$,
  '23505', null, 'no puede haber dos parciales vigentes del mismo trabajo'
);

-- 32. Reintentar la misma operación no duplica el evento
insert into public.eventos (clave_operacion, tipo, origen)
  values ('00000000-0000-0000-0000-000000000001', 'prueba', 'SISTEMA');
select throws_ok(
  $$ insert into public.eventos (clave_operacion, tipo, origen)
     values ('00000000-0000-0000-0000-000000000001', 'prueba', 'SISTEMA') $$,
  '23505', null, 'la misma clave de operación no se registra dos veces'
);

select * from finish();
rollback;
