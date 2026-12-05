-- KO-MTO · Copia de PRUEBAS a PRODUCCIÓN · 01/12/2026 · aprobado por administración
-- Se ejecuta UNA SOLA VEZ en el SQL Editor del proyecto ko-mantenimientos (producción).
-- 1) Copia la estructura: las 28 migraciones tal como están aplicadas en pruebas (mismo texto) y su historial.
-- 2) Copia los datos reales: zonas, clientes, centros, planes, servicios, correcciones, eventos e historial
--    de albaranes. NO copia cuentas, trabajos, salidas, avisos ni nada de prueba (están vacíos o no se copian).
-- 3) Deja vacíos los autores (las cuentas de pruebas no existen en producción) y pone al día los contadores.
-- Durante la copia apaga solo los disparadores propios de esas tablas; las claves foráneas se comprueban.
-- Si algo falla, no se aplica nada (todo va en un solo bloque).
--
-- ÚNICO CAMBIO QUE HACES TÚ: sustituir PEGA_AQUI por la cadena de conexión de PRUEBAS (Session pooler),
-- con la contraseña de la base de datos de pruebas ya puesta en lugar de [YOUR-PASSWORD].
-- Al terminar, NO guardes esta consulta en el SQL Editor.

create extension if not exists dblink with schema extensions;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key, statements text[], name text
);

do $$
declare
  c      text := 'PEGA_AQUI';
  r      record;
  s      text;
  t      text;
  cols   text;
  n      bigint;
  tablas text[] := array['zonas', 'clientes', 'centros', 'planes', 'servicios',
                         'correcciones_centro', 'eventos', 'albaran_lineas_erp'];
begin
  if c = 'PEGA_AQUI' then
    raise exception 'Falta pegar la cadena de conexión de pruebas en lugar de PEGA_AQUI';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations) then
    raise exception 'Producción ya tiene migraciones: esta copia no se repite';
  end if;

  perform extensions.dblink_connect('pruebas', c);

  -- 1. Estructura, en el mismo orden que en pruebas
  for r in select * from extensions.dblink('pruebas',
             'select version, name, statements from supabase_migrations.schema_migrations order by version')
             as x(version text, name text, statements text[]) loop
    foreach s in array r.statements loop
      execute s;
    end loop;
    insert into supabase_migrations.schema_migrations (version, name, statements)
    values (r.version, r.name, r.statements);
    raise notice 'Migración %', r.name;
  end loop;

  -- 2. Datos: estado final de pruebas. Los disparadores propios se apagan solo durante la copia (las
  --    claves foráneas se siguen comprobando). Los autores van vacíos: las cuentas de pruebas no existen aquí.
  foreach t in array tablas loop
    execute format('alter table public.%I disable trigger user', t);
    select string_agg(format('%I', column_name), ', ' order by ordinal_position),
           string_agg(case when column_name in ('autor', 'creado_por') then 'null' else format('%I', column_name) end,
                      ', ' order by ordinal_position)
      into cols, s
      from information_schema.columns
     where table_schema = 'public' and table_name = t and is_generated = 'NEVER';
    execute format(
      'insert into public.%1$I (%2$s) overriding system value
       select %4$s from jsonb_populate_recordset(null::public.%1$I,
         (select jsonb_agg(j::jsonb) from extensions.dblink(''pruebas'', %3$L) as x(j text)))',
      t, cols, format('select row_to_json(t)::text from public.%I t', t), s);
    get diagnostics n = row_count;
    execute format('alter table public.%I enable trigger user', t);
    raise notice 'Datos %: % filas', t, n;
  end loop;

  -- Contadores de id al día
  for r in select table_name, column_name from information_schema.columns
            where table_schema = 'public' and is_identity = 'YES' loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce((select max(%I) from public.%I), 0) + 1, false)',
                   'public.' || r.table_name, r.column_name, r.column_name, r.table_name);
  end loop;

  perform extensions.dblink_disconnect('pruebas');
  raise notice 'Copia terminada';
end $$;

-- Resumen: debe salir 28 migraciones y las mismas filas que en pruebas
select (select count(*) from supabase_migrations.schema_migrations) as migraciones,
       (select count(*) from public.clientes) as clientes,
       (select count(*) from public.centros)  as centros,
       (select count(*) from public.planes)   as planes,
       (select count(*) from public.servicios) as servicios,
       (select count(*) from public.zonas)    as zonas,
       (select count(*) from public.albaran_lineas_erp) as lineas_albaran;
