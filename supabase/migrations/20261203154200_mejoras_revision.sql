-- #165. Las correcciones de fecha de servicios vigentes se auditan en eventos.
create or replace function public.fn_servicio_historico_guardar(
  p_clave uuid, p_plan_id text, p_fecha date, p_motivo text,
  p_servicio_id bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_previo text;
  v_servicio public.servicios;
  v_renovacion date;
  v_id bigint;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_huella text := md5(jsonb_build_array(p_plan_id, p_fecha, v_motivo, p_servicio_id)::text);
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración puede corregir servicios históricos';
  end if;
  if p_clave is null or p_fecha is null
     or p_fecha > (now() at time zone 'Europe/Madrid')::date or v_motivo = '' then
    raise exception 'Indica la fecha real del servicio y el motivo';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_clave::text, 0));
  v_previo := public.fn_dato_reintento(p_clave, 'servicio_historico_guardar', v_huella);
  if v_previo is not null then
    return v_previo::bigint;
  end if;

  perform 1 from public.planes where id = p_plan_id for update;
  if not found then
    raise exception 'El plan no existe';
  end if;

  if p_servicio_id is not null then
    select * into v_servicio from public.servicios
      where id = p_servicio_id and plan_id = p_plan_id and not anulado for update;
    if not found then
      raise exception 'El servicio vigente no pertenece al plan';
    end if;
  end if;

  if p_servicio_id is null or (v_servicio.trabajo_id is null and v_servicio.fecha_renovacion is not null) then
    v_renovacion := p_fecha;
  else
    -- En un trabajo, la renovación sigue vinculada al último equipo terminado.
    v_renovacion := v_servicio.fecha_renovacion;
  end if;

  if (p_servicio_id is null or v_servicio.tipo = 'MANTENIMIENTO' and v_servicio.resultado = 'REALIZADO')
     and exists (
    select 1 from public.servicios where plan_id = p_plan_id and not anulado
      and tipo = 'MANTENIMIENTO' and resultado = 'REALIZADO' and fecha = p_fecha
      and id is distinct from p_servicio_id
  ) then
    raise exception 'Ya existe un mantenimiento realizado para esa fecha';
  end if;

  if p_servicio_id is null then
    insert into public.servicios (plan_id, tipo, resultado, fecha, fecha_renovacion, origen, creado_por)
    values (p_plan_id, 'MANTENIMIENTO', 'REALIZADO', p_fecha, v_renovacion, 'REGISTRO_DIFERIDO', v_quien.autor)
    returning id into v_id;
  else
    -- El ID permanece estable para los albaranes y demás referencias al servicio.
    update public.servicios set fecha = p_fecha, fecha_renovacion = v_renovacion
      where id = p_servicio_id returning id into v_id;
  end if;

  perform public.fn_evento_registrar(p_clave, 'servicio_historico_guardar', 'servicios', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'motivo', v_motivo,
      'fecha_anterior', v_servicio.fecha, 'fecha_nueva', p_fecha,
      'renovacion_anterior', v_servicio.fecha_renovacion, 'renovacion_nueva', v_renovacion, 'peticion', v_huella),
    'OFICINA', v_quien.autor);
  return v_id;
end;
$$;

create or replace function public.fn_pedido_borrador_guardar(
  p_clave uuid, p_trabajo_id bigint, p_revision integer, p_lineas jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_actual jsonb;
  v_lineas jsonb;
  v_previo text;
  v_revision integer;
  v_huella text := md5(jsonb_build_array(p_trabajo_id, p_revision, p_lineas)::text);
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null then raise exception 'Trabajo fuera de tu ámbito de pedidos'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_clave::text, 0));
  perform 1 from public.trabajos where id = p_trabajo_id for update;
  v_previo := public.fn_dato_reintento(p_clave, 'pedido_borrador_guardar', v_huella);
  if v_previo is not null then
    -- fn_dato_reintento ya comprobó el autor y los datos. Los eventos antiguos guardaban
    -- la revisión en registro_id. Los nuevos la guardan en datos.
    select coalesce((datos->>'revision')::integer, v_previo::integer) into v_revision
      from public.eventos where clave_operacion = p_clave;
    return v_revision;
  end if;
  v_actual := public.fn_pedido_borrador_abrir(p_trabajo_id);
  if (v_actual->>'bloqueado')::boolean then
    raise exception 'El trabajo ya está en un fichero de pedidos vigente';
  end if;
  v_revision := (v_actual->>'revision')::integer;
  if p_revision is distinct from v_revision then
    raise exception 'El borrador ha cambiado. Vuelve a abrirlo antes de guardar';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El pedido necesita al menos una línea';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lineas) as x(referencia text, cantidad_centesimas integer,
    pvp_centimos integer) where nullif(btrim(referencia), '') is null or coalesce(cantidad_centesimas, 0) <= 0
      or pvp_centimos < 0 or (v_quien.rol = 'tecnico' and pvp_centimos is not null)) then
    raise exception 'Líneas incorrectas o cambios de precio sin permiso';
  end if;
  if (select count(distinct upper(btrim(x->>'referencia'))) from jsonb_array_elements(p_lineas) x)
       <> jsonb_array_length(p_lineas) then
    raise exception 'Introduce una línea por referencia';
  end if;

  select jsonb_agg(jsonb_build_object('referencia', btrim(x->>'referencia'),
    'descripcion', btrim(coalesce(x->>'descripcion', '')), 'cantidad_centesimas', x->'cantidad_centesimas',
    'pvp_centimos', case when v_quien.rol <> 'tecnico' then x->'pvp_centimos' else (
      select anterior->'pvp_centimos' from jsonb_array_elements(v_actual->'lineas') anterior
      where upper(btrim(anterior->>'referencia')) = upper(btrim(x->>'referencia')) limit 1
    ) end) order by orden)
    into v_lineas from jsonb_array_elements(p_lineas) with ordinality as entrada(x, orden);
  v_revision := v_revision + 1;
  insert into public.pedido_borradores (trabajo_id, lineas, revision, autor)
    values (p_trabajo_id, v_lineas, v_revision, v_quien.autor)
    on conflict (trabajo_id) do update set lineas = excluded.lineas, revision = excluded.revision,
      autor = excluded.autor, actualizado_en = now();
  perform public.fn_evento_registrar(p_clave, 'pedido_borrador_guardar', 'pedido_borradores', p_trabajo_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'revision', v_revision, 'peticion', v_huella),
    case when v_quien.rol = 'tecnico' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_revision;
end;
$$;
