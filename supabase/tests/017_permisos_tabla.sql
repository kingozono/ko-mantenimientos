-- Encargo #16/#17 · Permisos de tabla explícitos: los mismos en local y en Supabase.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

create temp table esperado (tabla text, escritura boolean);
insert into esperado values
  ('zonas', false), ('clientes', false), ('centros', false), ('correcciones_centro', false), ('planes', false),
  ('equipos', false), ('plan_equipos', false), ('trabajos', false), ('salidas', true), ('paradas', true),
  ('usuarios', true), ('fotos', false),
  ('trabajo_alcance', false), ('trabajo_equipos', false), ('servicios', false), ('albaranes', false),
  ('rectificaciones', false), ('eventos', false), ('conflictos', false), ('pedidos_ficheros', false);

select is((select count(*)::int from esperado e
            where not has_table_privilege('authenticated', 'public.' || e.tabla, 'select')),
          0, '1. con sesión se pueden leer las 20 tablas (RLS decide qué filas)');
select is((select count(*)::int from esperado e
            where e.escritura and not (has_table_privilege('authenticated', 'public.' || e.tabla, 'insert')
                                       and has_table_privilege('authenticated', 'public.' || e.tabla, 'update'))),
          0, '2. escritura directa donde hay política: salidas, paradas y cuentas (los trabajos, solo por sus funciones desde 20270101190000)');
select is((select string_agg(e.tabla, ',' order by e.tabla) from esperado e
            where not e.escritura and (has_table_privilege('authenticated', 'public.' || e.tabla, 'insert')
                                       or has_table_privilege('authenticated', 'public.' || e.tabla, 'update'))),
          null, '3. sin escritura directa en las tablas que solo cambian las funciones de negocio (datos maestros desde #108)');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v')
              and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
                   or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))),
          0, '4. anon: ningún permiso en ninguna tabla ni vista');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'v' and c.relname like 'v\_%'
              and not has_table_privilege('authenticated', c.oid, 'select')),
          0, '5. con sesión se pueden leer todas las vistas');
select is((select count(*)::int from information_schema.role_table_grants
            where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('DELETE', 'TRUNCATE')),
          0, '6. nadie borra ni vacía tablas');

select * from finish();
rollback;
