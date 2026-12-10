-- Terminar un equipo de un trabajo de TALLER solo cuando ya ha salido del cliente (decisión de administración
-- 10/12/2026, opción 1: «como está»). Se sigue pudiendo terminar lo recogido (de camino), lo que está en el
-- taller y lo que está a medias, como decidió administración el 06/12; lo que sigue EN_CLIENTE, no: primero se
-- recoge o se recibe en el taller. En un mantenimiento en el CENTRO el equipo nunca sale del cliente: no cambia.
-- Las pantallas ya no lo ofrecían; esto cierra el hueco en el servidor (RPC directa o anotación antigua de la cola).
-- La función se reescribe entera con el texto vigente (20261130150000_trabajos + security definer de
-- 20261202110000_acceso_rls) y la comprobación nueva; no cambia nada más. Repositorio público: sin datos.

create or replace function public.fn_trabajo_equipo_terminar(
  p_clave uuid, p_trabajo_equipo_id bigint, p_fecha date,
  p_cantidad integer default null, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
  v_te   public.trabajo_equipos;
  v_id   bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- Orden de bloqueo común a todas las operaciones: primero el trabajo, después sus equipos.
  perform public.fn_trabajo_abierto(
    (select te.trabajo_id from public.trabajo_equipos te where te.id = p_trabajo_equipo_id));
  select * into v_te from public.trabajo_equipos te where te.id = p_trabajo_equipo_id for update;
  if not found or v_te.anulado then
    raise exception 'La fila % de equipos del trabajo no existe o está anulada', p_trabajo_equipo_id;
  end if;
  if v_te.situacion in ('TERMINADO', 'ENTREGADO') then
    raise exception 'Ya está terminado';
  end if;
  if v_te.situacion = 'EN_CLIENTE'
     and exists (select 1 from public.trabajos t where t.id = v_te.trabajo_id and t.donde_se_hace = 'TALLER') then
    raise exception 'El equipo sigue en el cliente: en un trabajo de taller, primero se recoge o se recibe en el taller';
  end if;
  if p_cantidad is not null and (v_te.equipo_id is not null or p_cantidad < 1 or p_cantidad > v_te.cantidad) then
    raise exception 'Cantidad % no válida para esta fila', p_cantidad;
  end if;

  if p_cantidad is not null and p_cantidad < v_te.cantidad then
    -- Se termina solo una parte del bloque: el resto sigue pendiente.
    update public.trabajo_equipos set cantidad = cantidad - p_cantidad, actualizado_por = p_autor, actualizado_en = now()
     where id = v_te.id;
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, terminado_en, actualizado_por)
    values (v_te.trabajo_id, null, p_cantidad, 'TERMINADO', p_fecha, p_autor)
    returning id into v_id;
  else
    update public.trabajo_equipos
       set situacion = 'TERMINADO', terminado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
     where id = v_te.id;
    v_id := v_te.id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_equipo_terminar', 'trabajo_equipos', v_id::text,
    jsonb_build_object('trabajo_id', v_te.trabajo_id, 'fecha', p_fecha, 'cantidad', coalesce(p_cantidad, v_te.cantidad)),
    p_origen, p_autor);
  return v_id;
end $$;
