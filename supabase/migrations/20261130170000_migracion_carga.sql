-- KO-MTO · Encargo #18 · Carga desde el Excel de control (V1.4.0).
-- `migracion.fn_cargar_excel(p_datos jsonb)` recibe lo que el script `migracion/cargar_excel.py`
-- ha leído de una COPIA del Excel (CONTROL y REGISTRO) y lo escribe en una sola transacción:
--   clientes, centros y planes → alta o actualización (upsert); repetir no duplica.
--   servicios → uno por clave (fila de REGISTRO o último servicio vigente de CONTROL).
--     La clave queda en `eventos.clave_operacion` (md5 de la clave → uuid): repetir no duplica.
--     Un servicio migrado cuya clave ya no viene en el Excel se ANULA (baja lógica + evento),
--     solo en los planes que trae la carga. Los servicios de la app no se tocan nunca.
-- Esquema aparte `migracion`: no lo expone la API y ni anon ni authenticated pueden usarlo.
-- Lo ejecuta solo quien tiene la conexión directa a la base de datos.
-- Repositorio público: sin datos.

create schema if not exists migracion;
revoke all on schema migracion from public, anon, authenticated, service_role;

create function migracion.fn_cargar_excel(p_datos jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_planes        jsonb := coalesce(p_datos -> 'planes', '[]'::jsonb);
  v_clientes      jsonb := coalesce(p_datos -> 'clientes', '[]'::jsonb);
  v_centros       jsonb := coalesce(p_datos -> 'centros', '[]'::jsonb);
  v_servicios     jsonb := coalesce(p_datos -> 'servicios', '[]'::jsonb);
  v_plan_ids      text[];
  v_claves        uuid[];
  s               record;
  v_clave         uuid;
  v_registro      text;
  v_anulado       boolean;
  v_id            bigint;
  n_cli_nuevos    integer; n_cli_act integer;
  n_cen_nuevos    integer; n_cen_act integer;
  n_pla_nuevos    integer; n_pla_act integer;
  n_ser_nuevos    integer := 0;
  n_ser_iguales   integer := 0;
  n_ser_reactiv   integer := 0;
  n_ser_anulados  integer := 0;
begin
  -- ---------------------------------------------------------------- comprobaciones
  if jsonb_typeof(v_planes) <> 'array' or jsonb_array_length(v_planes) = 0 then
    raise exception 'La carga no trae planes: no se hace nada';
  end if;

  select array_agg(x ->> 'id') into v_plan_ids from jsonb_array_elements(v_planes) x;
  if (select count(distinct u) from unnest(v_plan_ids) u) <> cardinality(v_plan_ids) then
    raise exception 'Hay planes repetidos en la carga';
  end if;
  if (select count(distinct x ->> 'codigo_erp') from jsonb_array_elements(v_clientes) x)
     <> jsonb_array_length(v_clientes) then
    raise exception 'Hay clientes repetidos en la carga';
  end if;
  if (select count(distinct (x ->> 'codigo_erp', x ->> 'numero')) from jsonb_array_elements(v_centros) x)
     <> jsonb_array_length(v_centros) then
    raise exception 'Hay centros repetidos en la carga';
  end if;
  if (select count(distinct x ->> 'clave') from jsonb_array_elements(v_servicios) x)
     <> jsonb_array_length(v_servicios) then
    raise exception 'Hay claves de servicio repetidas en la carga';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_servicios) x
    where not (x ->> 'plan_id') = any (v_plan_ids)
  ) then
    raise exception 'Hay servicios de planes que no vienen en la carga';
  end if;

  -- ---------------------------------------------------------------- clientes
  with src as (
    select * from jsonb_to_recordset(v_clientes) as x(codigo_erp text, nombre text, nombre_comercial text)
  ), up as (
    insert into public.clientes as c (codigo_erp, nombre, nombre_comercial)
    select codigo_erp, nombre, nombre_comercial from src
    on conflict (codigo_erp) do update
      set nombre = excluded.nombre,
          nombre_comercial = excluded.nombre_comercial
      where (c.nombre, c.nombre_comercial) is distinct from (excluded.nombre, excluded.nombre_comercial)
    returning (xmax = 0) as nuevo
  )
  select count(*) filter (where nuevo), count(*) filter (where not nuevo)
  into n_cli_nuevos, n_cli_act from up;

  -- ---------------------------------------------------------------- centros
  if exists (
    select 1 from jsonb_array_elements(v_centros) x
    left join public.clientes c on c.codigo_erp = x ->> 'codigo_erp'
    where c.id is null
  ) then
    raise exception 'Hay centros de clientes que no existen';
  end if;

  with src as (
    select c.id as cliente_id, x.*
    from jsonb_to_recordset(v_centros) as x(
      codigo_erp text, numero text, nombre text, direccion text, codigo_postal text,
      poblacion text, telefono text, contacto text)
    join public.clientes c on c.codigo_erp = x.codigo_erp
  ), up as (
    insert into public.centros as t
      (cliente_id, numero, nombre, direccion, codigo_postal, poblacion, telefono, contacto)
    select cliente_id, numero, nombre, direccion, codigo_postal, poblacion, telefono, contacto from src
    on conflict (cliente_id, numero) do update
      set nombre = excluded.nombre,
          direccion = excluded.direccion,
          codigo_postal = excluded.codigo_postal,
          poblacion = excluded.poblacion,
          telefono = excluded.telefono,
          contacto = excluded.contacto
      where (t.nombre, t.direccion, t.codigo_postal, t.poblacion, t.telefono, t.contacto)
            is distinct from
            (excluded.nombre, excluded.direccion, excluded.codigo_postal, excluded.poblacion,
             excluded.telefono, excluded.contacto)
    returning (xmax = 0) as nuevo
  )
  select count(*) filter (where nuevo), count(*) filter (where not nuevo)
  into n_cen_nuevos, n_cen_act from up;

  -- ---------------------------------------------------------------- planes
  -- El centro sale del propio ID cccc-cc-pp: cliente cccc, centro cc.
  if exists (
    select 1 from unnest(v_plan_ids) p
    left join public.clientes c on c.codigo_erp = split_part(p, '-', 1)
    left join public.centros t on t.cliente_id = c.id and t.numero = split_part(p, '-', 2)
    where t.id is null
  ) then
    raise exception 'Hay planes cuyo centro (cccc-cc) no existe';
  end if;

  with src as (
    select t.id as centro_id, x.*
    from jsonb_to_recordset(v_planes) as x(
      id text, periodicidad_meses smallint, nivel_periodicidad text, situacion text,
      reclama boolean, validado boolean, fecha_programada date, nivel_detalle text,
      cantidad_prevista integer, descripcion_equipos text, donde_se_hace text, notas text)
    join public.clientes c on c.codigo_erp = split_part(x.id, '-', 1)
    join public.centros t on t.cliente_id = c.id and t.numero = split_part(x.id, '-', 2)
  ), up as (
    insert into public.planes as p
      (id, centro_id, periodicidad_meses, nivel_periodicidad, situacion, reclama, validado,
       fecha_programada, nivel_detalle, cantidad_prevista, descripcion_equipos, donde_se_hace, notas)
    select id, centro_id, periodicidad_meses,
           coalesce(nivel_periodicidad, 'SIN CONFIRMAR'), coalesce(situacion, 'ACTIVO'),
           coalesce(reclama, false), coalesce(validado, false), fecha_programada,
           coalesce(nivel_detalle, 'SIN_CANTIDAD'), cantidad_prevista, descripcion_equipos,
           coalesce(donde_se_hace, 'TALLER'), notas
    from src
    on conflict (id) do update
      set centro_id = excluded.centro_id,
          periodicidad_meses = excluded.periodicidad_meses,
          nivel_periodicidad = excluded.nivel_periodicidad,
          situacion = excluded.situacion,
          reclama = excluded.reclama,
          validado = excluded.validado,
          fecha_programada = excluded.fecha_programada,
          nivel_detalle = excluded.nivel_detalle,
          cantidad_prevista = excluded.cantidad_prevista,
          descripcion_equipos = excluded.descripcion_equipos,
          donde_se_hace = excluded.donde_se_hace,
          notas = excluded.notas
      where (p.centro_id, p.periodicidad_meses, p.nivel_periodicidad, p.situacion, p.reclama,
             p.validado, p.fecha_programada, p.nivel_detalle, p.cantidad_prevista,
             p.descripcion_equipos, p.donde_se_hace, p.notas)
            is distinct from
            (excluded.centro_id, excluded.periodicidad_meses, excluded.nivel_periodicidad,
             excluded.situacion, excluded.reclama, excluded.validado, excluded.fecha_programada,
             excluded.nivel_detalle, excluded.cantidad_prevista, excluded.descripcion_equipos,
             excluded.donde_se_hace, excluded.notas)
    returning (xmax = 0) as nuevo
  )
  select count(*) filter (where nuevo), count(*) filter (where not nuevo)
  into n_pla_nuevos, n_pla_act from up;

  -- ---------------------------------------------------------------- servicios
  v_claves := '{}';
  for s in
    select * from jsonb_to_recordset(v_servicios) as x(
      clave text, plan_id text, tipo text, resultado text, fecha date,
      periodicidad_confirmada smallint, notas text, fuente text)
  loop
    v_clave := md5('ko-mto-migracion:' || s.clave)::uuid;
    v_claves := v_claves || v_clave;

    select e.registro_id into v_registro
    from public.eventos e
    where e.clave_operacion = v_clave;

    if found then
      -- Ya cargado. Si una carga anterior lo anuló (salió del Excel) y vuelve, se reactiva.
      select sv.anulado into v_anulado from public.servicios sv where sv.id = v_registro::bigint;
      if v_anulado then
        update public.servicios set anulado = false where id = v_registro::bigint;
        insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen)
        values (gen_random_uuid(), 'MIGRACION_SERVICIO_REACTIVADO', 'servicios', v_registro,
                jsonb_build_object('plan_id', s.plan_id), 'MIGRACION');
        n_ser_reactiv := n_ser_reactiv + 1;
      else
        n_ser_iguales := n_ser_iguales + 1;
      end if;
    else
      insert into public.servicios
        (plan_id, tipo, resultado, fecha, periodicidad_confirmada, origen, notas)
      values
        (s.plan_id, s.tipo, s.resultado, s.fecha, s.periodicidad_confirmada, 'MIGRACION', s.notas)
      returning id into v_id;
      insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen)
      values (v_clave, 'MIGRACION_SERVICIO', 'servicios', v_id::text,
              jsonb_build_object('plan_id', s.plan_id, 'fuente', s.fuente), 'MIGRACION');
      n_ser_nuevos := n_ser_nuevos + 1;
    end if;
  end loop;

  -- Servicios migrados antes que ya no vienen en el Excel → baja lógica + evento.
  -- Solo de los planes de esta carga y solo los creados por la migración.
  for s in
    select sv.id, sv.plan_id
    from public.eventos e
    join public.servicios sv on sv.id = e.registro_id::bigint
    where e.tipo = 'MIGRACION_SERVICIO'
      and e.tabla = 'servicios'
      and sv.origen = 'MIGRACION'
      and not sv.anulado
      and sv.plan_id = any (v_plan_ids)
      and not e.clave_operacion = any (v_claves)
  loop
    update public.servicios set anulado = true where id = s.id;
    insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen)
    values (gen_random_uuid(), 'MIGRACION_SERVICIO_ANULADO', 'servicios', s.id::text,
            jsonb_build_object('plan_id', s.plan_id, 'motivo', 'ya no está en el Excel'), 'MIGRACION');
    n_ser_anulados := n_ser_anulados + 1;
  end loop;

  return jsonb_build_object(
    'clientes',  jsonb_build_object('nuevos', n_cli_nuevos, 'actualizados', n_cli_act),
    'centros',   jsonb_build_object('nuevos', n_cen_nuevos, 'actualizados', n_cen_act),
    'planes',    jsonb_build_object('nuevos', n_pla_nuevos, 'actualizados', n_pla_act),
    'servicios', jsonb_build_object('nuevos', n_ser_nuevos, 'sin_cambios', n_ser_iguales,
                                    'reactivados', n_ser_reactiv, 'anulados', n_ser_anulados)
  );
end $$;

comment on function migracion.fn_cargar_excel(jsonb) is
  'Carga idempotente desde el Excel V1.4.0 (CONTROL y REGISTRO) leído por migracion/cargar_excel.py. Solo conexión directa; sin acceso desde la API.';

revoke all on function migracion.fn_cargar_excel(jsonb) from public, anon, authenticated, service_role;
