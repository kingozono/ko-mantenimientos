-- KO-MTO · Encargo de cierre de salida y llegada al taller (decisión de administración del 06/12/2026).
-- Cerrar una salida es una acción de oficina o administración y hace dos cosas, en una sola operación:
--   1. La salida pasa a CERRADA.
--   2. Los equipos RECOGIDOS (de camino) de los trabajos de taller que tenían una parada de RECOGIDA en esa
--      salida (no aplazada) pasan a EN_TALLER: llegan solos, sin que nadie marque la llegada.
-- Un trabajo se ata a la parada por su trabajo_id o, si la parada no lo tiene, por el plan (trabajo abierto de ese plan).
-- No toca servicios, resultados, vencimientos ni equipos que no estén RECOGIDOS. Idempotente por clave, con evento.

create function public.fn_salida_cerrar(p_clave uuid, p_salida_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_evento  public.eventos;
  v_salida  public.salidas;
  v_trabajos bigint[];
  v_n       integer;
  v_huella  text := md5(jsonb_build_array('salida_cerrar', p_salida_id)::text);
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Perfil sin permiso para cerrar una salida';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('salida_cerrar|' || p_clave::text, 0));
  select * into v_evento from public.eventos where clave_operacion = p_clave;
  if found then
    if v_evento.tipo is distinct from 'salida_cerrar'
       or v_evento.registro_id is distinct from p_salida_id::text
       or v_evento.autor is distinct from v_quien.autor
       or v_evento.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return coalesce((v_evento.datos ->> 'equipos')::integer, 0);
  end if;

  select * into v_salida from public.salidas where id = p_salida_id for update;
  if not found then raise exception 'La salida no existe'; end if;
  if v_salida.estado not in ('CONFIRMADA', 'EN_CURSO') then
    raise exception 'Solo se puede cerrar una salida confirmada (estado actual: %)', v_salida.estado;
  end if;

  select coalesce(array_agg(distinct t.id order by t.id), '{}') into v_trabajos
    from public.paradas p
    join public.trabajos t
      on t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
     and (t.id = p.trabajo_id or (p.trabajo_id is null and t.plan_id = p.plan_id))
   where p.salida_id = p_salida_id and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA';

  with llegados as (
    update public.trabajo_equipos te
       set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
     where te.trabajo_id = any (v_trabajos) and not te.anulado and te.situacion = 'RECOGIDO'
     returning coalesce(te.cantidad, 1) as cantidad
  )
  select coalesce(sum(cantidad), 0)::integer into v_n from llegados;

  update public.salidas set estado = 'CERRADA' where id = p_salida_id;

  perform public.fn_evento_registrar(p_clave, 'salida_cerrar', 'salidas', p_salida_id::text,
    jsonb_build_object('salida_id', p_salida_id, 'equipos', v_n, 'trabajos', to_jsonb(v_trabajos), 'peticion', v_huella),
    'OFICINA', v_quien.autor);
  return v_n;
end;
$$;
revoke all on function public.fn_salida_cerrar(uuid, bigint) from public, anon, authenticated;
grant execute on function public.fn_salida_cerrar(uuid, bigint) to authenticated;
