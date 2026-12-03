-- #151. Cierre del trabajo y contrato de la pantalla.
create or replace view public.v_trabajos_progreso
with (security_invoker = true)
as
  with alcance as (
    select distinct on (a.trabajo_id) a.trabajo_id, a.nivel_detalle, a.cantidad
    from public.trabajo_alcance a
    -- El id respeta el orden real de aplicación (bajo el bloqueo del trabajo); creado_en no.
    order by a.trabajo_id, a.id desc
  ),
  equipos as (
    select
      te.trabajo_id,
      sum(te.cantidad) filter (where te.situacion in ('TERMINADO', 'ENTREGADO'))      as terminados,
      sum(te.cantidad) filter (where te.situacion = 'ENTREGADO')                      as entregados,
      sum(te.cantidad) filter (where te.situacion = 'TERMINADO')                      as pendientes_entrega,
      sum(te.cantidad) filter (where te.equipo_id is null)                            as sin_identificar,
      sum(te.cantidad) filter (where te.equipo_id is not null)                        as identificados,
      sum(te.cantidad) filter (where te.situacion <> 'ENTREGADO') as no_entregados,
      max(te.terminado_en)                                                            as fecha_ultimo_terminado
    from public.trabajo_equipos te
    where not te.anulado
    group by te.trabajo_id
  )
  select
    t.id                                            as trabajo_id,
    t.plan_id,
    t.tipo,
    t.estado,
    al.nivel_detalle,
    al.cantidad                                     as alcance_vigente,
    coalesce(e.identificados, 0)::integer           as identificados,
    coalesce(e.sin_identificar, 0)::integer         as sin_identificar,
    coalesce(e.terminados, 0)::integer              as terminados,
    greatest(coalesce(al.cantidad, 0) - coalesce(e.terminados, 0), 0)::integer as pendientes,
    coalesce(e.pendientes_entrega, 0)::integer      as pendientes_entrega,
    coalesce(e.entregados, 0)::integer              as entregados,
    -- Completo: lo terminado cubre el alcance vigente (sin cantidad: lo decide el servicio, #11).
    (al.cantidad is not null and al.cantidad > 0 and coalesce(e.terminados, 0) >= al.cantidad) as completo,
    e.fecha_ultimo_terminado,
    cierre.motivo is null as se_puede_cerrar,
    cierre.motivo as motivo_no_cerrable
  from public.trabajos t
  left join alcance al on al.trabajo_id = t.id
  left join equipos e on e.trabajo_id = t.id
  cross join lateral (
    select case
      when auth.uid() is not null and not public.fn_es_oficina()
        then 'Solo oficina y administración cierran trabajos'
      when t.estado <> 'ABIERTO' then 'El trabajo ya está cerrado'
      when not exists (
        select 1 from public.servicios s
        where s.trabajo_id = t.id and s.resultado = 'REALIZADO' and not s.anulado
      ) then 'Falta registrar el resultado REALIZADO'
      -- En centro el equipo permanece con el cliente, sin devolución de taller.
      when t.donde_se_hace = 'TALLER' and coalesce(e.no_entregados, 0) > 0
        then format('Quedan %s equipos por entregar', e.no_entregados)
    end as motivo
  ) cierre;

create function public.fn_trabajo_cerrar(
  p_clave uuid,
  p_trabajo_id bigint,
  p_notas text default null,
  p_autor uuid default null,
  p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_previo text;
  v_motivo text;
  v_huella text := md5(jsonb_build_array('trabajo_cerrar', p_trabajo_id, p_notas)::text);
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
    raise exception 'Solo oficina y administración cierran trabajos';
  end if;

  -- El cierre comparte el bloqueo del trabajo con entrega, resultado y rectificación.
  perform 1 from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo no existe';
  end if;

  -- El reintento concurrente lee el evento una vez liberado el bloqueo.
  v_previo := public.fn_dato_reintento(p_clave, 'trabajo_cerrar', v_huella);
  if v_previo is not null then
    return v_previo::bigint;
  end if;

  select p.motivo_no_cerrable into v_motivo
  from public.v_trabajos_progreso p where p.trabajo_id = p_trabajo_id;
  if v_motivo is not null then
    raise exception '%', v_motivo;
  end if;

  update public.trabajos
     set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor
   where id = p_trabajo_id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_cerrar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('notas', p_notas, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return p_trabajo_id;
end;
$$;

revoke all on function public.fn_trabajo_cerrar(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_cerrar(uuid, bigint, text, uuid, text) to authenticated;
