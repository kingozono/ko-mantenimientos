-- Historial de recogidas (#324): el evento de recogida guarda QUÉ se recogió (fila, equipo y cantidad de cada
-- fila que pasa a RECOGIDO), además de lo que ya guardaba (fecha y número de filas). Así la pantalla «Recogidos»
-- no tiene que deducirlo de la situación actual, que cambia después (taller, entregado, filas divididas).
-- Solo añade datos al evento: la recogida hace exactamente lo mismo que antes. Los eventos ya registrados no se
-- tocan (la pantalla dice que no tienen detalle). Repositorio público: sin datos.

create or replace function public.fn_trabajo_recoger(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
  v_n    integer;
  v_eq   jsonb;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return 0;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);

  with movidas as (
    update public.trabajo_equipos te
       set situacion = 'RECOGIDO', actualizado_por = p_autor, actualizado_en = now()
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
    returning te.id, te.equipo_id, te.cantidad)
  select count(*)::integer,
         coalesce(jsonb_agg(jsonb_build_object('fila', m.id, 'equipo_id', m.equipo_id, 'cantidad', m.cantidad) order by m.id), '[]'::jsonb)
    into v_n, v_eq
    from movidas m;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_recoger', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('fecha', p_fecha, 'filas', v_n, 'equipos', v_eq), p_origen, p_autor);
  return v_n;
end $$;
revoke all on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text) to authenticated;
