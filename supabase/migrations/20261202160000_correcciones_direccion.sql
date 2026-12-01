-- KO-MTO · Encargo #39 · Correcciones de dirección con historial.
-- 1. La carga del Excel guarda la procedencia de la dirección de cada centro en correcciones_centro
--    (MANUAL > ENVIO_LIDER > FICHA, según «Situación de la dirección») y el estado de la dirección.
-- 2. Un campo con corrección VIGENTE hecha en la app (autor no nulo) no se pisa al recargar el Excel.
-- 3. Cuando oficina cambia en la app un dato de contacto o dirección de un centro, queda una
--    corrección MANUAL con su autor y la anterior pasa a SUSTITUIDA (historial).
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- ¿Tiene el campo una corrección VIGENTE hecha en la app?
-- ---------------------------------------------------------------------------
create function migracion.fn_campo_protegido(p_centro_id bigint, p_campo text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select p_centro_id is not null and exists (
    select 1 from public.correcciones_centro cc
    where cc.centro_id = p_centro_id and cc.campo = p_campo
      and cc.estado = 'VIGENTE' and cc.autor is not null)
$$;
revoke all on function migracion.fn_campo_protegido(bigint, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Carga del Excel con correcciones (sustituye a la de 20261130170000)
-- ---------------------------------------------------------------------------
create or replace function migracion.fn_cargar_excel(p_datos jsonb)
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
  v_cen           record;
  v_campo         text;
  v_valor         text;
  v_vigente       public.correcciones_centro;
  n_cor_nuevas    integer := 0;
  n_cor_sustit    integer := 0;
  n_cor_respet    integer := 0;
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

  -- Un campo con corrección VIGENTE hecha en la app (autor no nulo) no se pisa con el Excel (#39).
  with raw as (
    select cl.id as cliente_id, x.*
    from jsonb_to_recordset(v_centros) as x(
      codigo_erp text, numero text, nombre text, direccion text, codigo_postal text,
      poblacion text, telefono text, contacto text, estado_direccion text, procedencia text, correccion jsonb)
    join public.clientes cl on cl.codigo_erp = x.codigo_erp
  ), raw2 as (
    -- Si el Excel trae una corrección (MANUAL / ENVIO_LIDER / FICHA), sus valores son los que se usan
    -- también en centros, para que la ficha y la ruta muestren lo mismo.
    select r.*,
      coalesce(case when r.procedencia is not null then nullif(btrim(r.correccion ->> 'direccion'), '') end, r.direccion) as dir_usa,
      coalesce(case when r.procedencia is not null then nullif(btrim(r.correccion ->> 'codigo_postal'), '') end, r.codigo_postal) as cp_usa,
      coalesce(case when r.procedencia is not null then nullif(btrim(r.correccion ->> 'poblacion'), '') end, r.poblacion) as pob_usa
    from raw r
  ), src as (
    select r.cliente_id, r.numero, r.nombre,
      case when migracion.fn_campo_protegido(t0.id, 'direccion')     then t0.direccion     else r.dir_usa end as direccion,
      case when migracion.fn_campo_protegido(t0.id, 'codigo_postal') then t0.codigo_postal else r.cp_usa end as codigo_postal,
      case when migracion.fn_campo_protegido(t0.id, 'poblacion')     then t0.poblacion     else r.pob_usa end as poblacion,
      case when migracion.fn_campo_protegido(t0.id, 'telefono')      then t0.telefono      else r.telefono end as telefono,
      case when migracion.fn_campo_protegido(t0.id, 'contacto')      then t0.contacto      else r.contacto end as contacto,
      case when migracion.fn_campo_protegido(t0.id, 'direccion')     then t0.estado_direccion
           else coalesce(r.estado_direccion, t0.estado_direccion, 'POR CONFIRMAR') end as estado_direccion
    from raw2 r
    left join public.centros t0 on t0.cliente_id = r.cliente_id and t0.numero = r.numero
  ), up as (
    insert into public.centros as t
      (cliente_id, numero, nombre, direccion, codigo_postal, poblacion, telefono, contacto, estado_direccion)
    select cliente_id, numero, nombre, direccion, codigo_postal, poblacion, telefono, contacto, estado_direccion from src
    on conflict (cliente_id, numero) do update
      set nombre = excluded.nombre,
          direccion = excluded.direccion,
          codigo_postal = excluded.codigo_postal,
          poblacion = excluded.poblacion,
          telefono = excluded.telefono,
          contacto = excluded.contacto,
          estado_direccion = excluded.estado_direccion
      where (t.nombre, t.direccion, t.codigo_postal, t.poblacion, t.telefono, t.contacto, t.estado_direccion)
            is distinct from
            (excluded.nombre, excluded.direccion, excluded.codigo_postal, excluded.poblacion,
             excluded.telefono, excluded.contacto, excluded.estado_direccion)
    returning (xmax = 0) as nuevo
  )
  select count(*) filter (where nuevo), count(*) filter (where not nuevo)
  into n_cen_nuevos, n_cen_act from up;

  -- ---------------------------------------------------------------- correcciones de dirección (#39)
  -- Procedencia de la dirección según el Excel: MANUAL > ENVIO_LIDER > FICHA. Las de la carga
  -- llevan autor nulo. Una corrección VIGENTE de la app nunca se toca. Si el Excel cambia o deja
  -- de traer la corrección, la anterior de la carga pasa a SUSTITUIDA (el historial se conserva).
  for v_cen in
    select t.id as centro_id, x.procedencia, x.correccion
    from jsonb_to_recordset(v_centros) as x(codigo_erp text, numero text, procedencia text, correccion jsonb)
    join public.clientes cl on cl.codigo_erp = x.codigo_erp
    join public.centros t on t.cliente_id = cl.id and t.numero = x.numero
  loop
    if v_cen.procedencia is not null and v_cen.procedencia not in ('MANUAL', 'ENVIO_LIDER', 'FICHA') then
      raise exception 'Procedencia de dirección desconocida: %', v_cen.procedencia;
    end if;
    foreach v_campo in array array['direccion', 'codigo_postal', 'poblacion'] loop
      v_valor := nullif(btrim(coalesce(v_cen.correccion ->> v_campo, '')), '');
      select * into v_vigente from public.correcciones_centro cc
       where cc.centro_id = v_cen.centro_id and cc.campo = v_campo and cc.estado = 'VIGENTE';
      if found and v_vigente.autor is not null then
        n_cor_respet := n_cor_respet + 1;          -- corregida en la app: manda la app
        continue;
      end if;
      if v_cen.procedencia is null or v_valor is null then
        if found then                               -- el Excel ya no la trae
          update public.correcciones_centro set estado = 'SUSTITUIDA' where id = v_vigente.id;
          n_cor_sustit := n_cor_sustit + 1;
        end if;
        continue;
      end if;
      if found and v_vigente.procedencia = v_cen.procedencia and v_vigente.valor = v_valor then
        continue;                                   -- sin cambios
      end if;
      if found then
        update public.correcciones_centro set estado = 'SUSTITUIDA' where id = v_vigente.id;
        n_cor_sustit := n_cor_sustit + 1;
      end if;
      insert into public.correcciones_centro (centro_id, campo, valor, procedencia)
      values (v_cen.centro_id, v_campo, v_valor, v_cen.procedencia);
      n_cor_nuevas := n_cor_nuevas + 1;
    end loop;
  end loop;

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
                                    'reactivados', n_ser_reactiv, 'anulados', n_ser_anulados),
    'correcciones', jsonb_build_object('nuevas', n_cor_nuevas, 'sustituidas', n_cor_sustit,
                                       'respetadas_app', n_cor_respet)
  );
end $$;

revoke all on function migracion.fn_cargar_excel(jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cambios hechos en la app sobre un centro → corrección MANUAL con historial
-- ---------------------------------------------------------------------------
create function public.fn_centro_registrar_correccion()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_campo text;
  v_nuevo text;
begin
  if auth.uid() is null then
    return new;               -- carga o mantenimiento sin sesión: no es una corrección de la app
  end if;
  foreach v_campo in array array['direccion', 'codigo_postal', 'poblacion', 'provincia',
                                 'contacto', 'telefono', 'email'] loop
    v_nuevo := to_jsonb(new) ->> v_campo;
    if v_nuevo is distinct from (to_jsonb(old) ->> v_campo) then
      update public.correcciones_centro set estado = 'SUSTITUIDA'
       where centro_id = new.id and campo = v_campo and estado = 'VIGENTE';
      -- También si se vacía: queda una corrección MANUAL con valor vacío, para que una recarga
      -- del Excel no vuelva a poner el dato que la oficina quitó. El autor lo sella sellar_autor.
      insert into public.correcciones_centro (centro_id, campo, valor, procedencia)
      values (new.id, v_campo, coalesce(v_nuevo, ''), 'MANUAL');
    end if;
  end loop;
  return new;
end $$;

revoke all on function public.fn_centro_registrar_correccion() from public, anon, authenticated;

create trigger centros_registrar_correccion
  after update on public.centros
  for each row execute function public.fn_centro_registrar_correccion();
