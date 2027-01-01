-- Vuelta atrás de 20270101190000_cierres_con_registro.sql. No toca datos: los eventos ya guardados conservan su huella («peticion»).
-- Devuelve a la oficina la escritura directa en `trabajos` (se podría volver a cerrar un trabajo sin registro).
grant insert, update on public.trabajos to authenticated;
drop trigger salidas_estado_directo on public.salidas;
drop function public.fn_salida_estado_directo();
CREATE OR REPLACE FUNCTION public.fn_parada_cambiar_hora(p_clave uuid, p_parada_id bigint, p_cita_hora time without time zone, p_motivo text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_prev text; v_quien record; v_parada public.paradas;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  v_parada := public.fn_parada_para_cambiar(p_parada_id, v_quien.rol);
  if p_cita_hora is not distinct from v_parada.cita_hora then raise exception 'La hora es la misma'; end if;
  -- Misma parada (mismo id, mismo trabajo y mismo pedido): solo cambia la hora.
  update public.paradas set cita_hora = p_cita_hora where id = v_parada.id;
  perform public.fn_evento_registrar(
    p_clave, 'parada_cambiar_hora', 'paradas', v_parada.id::text,
    jsonb_build_object('salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id,
                       'antes', v_parada.cita_hora, 'despues', p_cita_hora, 'motivo', nullif(btrim(coalesce(p_motivo, '')), '')),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $function$

;
CREATE OR REPLACE FUNCTION public.fn_parada_cancelar(p_clave uuid, p_parada_id bigint, p_motivo text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_prev text; v_quien record; v_parada public.paradas; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_motivo is null then raise exception 'Para cancelar una visita hay que escribir el motivo'; end if;
  v_parada := public.fn_parada_para_cambiar(p_parada_id, v_quien.rol);
  -- Solo la parada: no se tocan trabajo, pedido, contrato, equipos, servicios ni vencimientos.
  update public.paradas
     set cancelada_en = coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now()),
         cancelada_por = v_quien.autor, cancelada_motivo = v_motivo
   where id = v_parada.id;
  perform public.fn_evento_registrar(
    p_clave, 'parada_cancelar', 'paradas', v_parada.id::text,
    jsonb_build_object('salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id, 'trabajo_id', v_parada.trabajo_id,
                       'motivo', v_motivo, 'confirmacion_anterior', v_parada.confirmacion, 'cita_hora', v_parada.cita_hora),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $function$

;
drop function public.fn_evento_misma_peticion(uuid, text);
