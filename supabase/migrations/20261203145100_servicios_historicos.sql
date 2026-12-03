-- #161. Corrección administrativa y alta de mantenimientos históricos.
create function public.fn_servicio_historico_guardar(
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
    insert into public.rectificaciones (tabla, registro_id, motivo, autor)
    values ('servicios', v_id, v_motivo, v_quien.autor);
  end if;

  perform public.fn_evento_registrar(p_clave, 'servicio_historico_guardar', 'servicios', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'motivo', v_motivo,
      'fecha_anterior', v_servicio.fecha, 'fecha_nueva', p_fecha,
      'renovacion_anterior', v_servicio.fecha_renovacion, 'renovacion_nueva', v_renovacion, 'peticion', v_huella),
    'OFICINA', v_quien.autor);
  return v_id;
end;
$$;

revoke all on function public.fn_servicio_historico_guardar(uuid, text, date, text, bigint) from public, anon;
grant execute on function public.fn_servicio_historico_guardar(uuid, text, date, text, bigint) to authenticated;
