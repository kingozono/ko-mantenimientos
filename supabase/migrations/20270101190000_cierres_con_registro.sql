-- SAT-KO · Un trabajo o una salida no se cierran (ni cambia la urgencia) sin que quede registrado quién y cuándo.
--
-- Encargo de administración (01/01/2027, 18:17: «acepto todas tus recomendaciones»), fase 1 de la propuesta hecha tras la auditoría.
--   1. `trabajos`: la oficina solo los abre y los cambia con las funciones de la app, que dejan su fila en `eventos`. Hasta ahora una cuenta de
--      oficina podía escribir directamente en la tabla (cerrar, anular, cambiar la urgencia…) sin dejar rastro. Ninguna pantalla lo hace.
--   2. `salidas`: la app sí escribe directamente la fecha, el técnico, las notas y «Salida decidida», y sigue igual. Se impide crearla en otro
--      estado que PREPARADA y cualquier cambio directo de estado que no sea PREPARADA → CONFIRMADA. Cerrar es cosa de fn_salida_cerrar.
--   3. Cancelar una visita y cambiarle la hora: repetir la clave con otros datos se rechaza, como en el resto de operaciones (prueba 078, F4).
--
-- QUITA PERMISOS a la oficina y a administración en la tabla `trabajos` (insert y update directos). No toca ningún dato. Leer sigue igual.
-- Integrar NO aplica nada: hace falta el «aplica» de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20270101190000_cierres_con_registro.sql.

-- 1 · Trabajos: solo por sus funciones -------------------------------------------------------------------------------------------------------
revoke insert, update on public.trabajos from authenticated;

-- 2 · Salidas: el estado, solo PREPARADA → CONFIRMADA -----------------------------------------------------------------------------------------
-- Con los permisos de quien escribe (sin security definer): las funciones de la app escriben como su propietario y no les afecta.
create function public.fn_salida_estado_directo() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.estado <> 'PREPARADA' then raise exception 'Una salida nueva empieza preparada'; end if;
  elsif new.estado is distinct from old.estado and not (old.estado = 'PREPARADA' and new.estado = 'CONFIRMADA') then
    raise exception 'El estado de la salida no se cambia directamente: usa «Fin de salida»';
  end if;
  return new;
end $$;
revoke all on function public.fn_salida_estado_directo() from public, anon, authenticated;
create trigger salidas_estado_directo before insert or update of estado on public.salidas
  for each row execute function public.fn_salida_estado_directo();

-- 3 · Repetir la clave con otros datos ---------------------------------------------------------------------------------------------------------
-- Lo anotado antes de este cambio no lleva huella: su reintento se sigue atendiendo como siempre.
create function public.fn_evento_misma_peticion(p_clave uuid, p_huella text) returns void language plpgsql stable set search_path = '' as $$
declare v text;
begin
  select e.datos ->> 'peticion' into v from public.eventos e where e.clave_operacion = p_clave;
  if v is not null and v <> p_huella then raise exception 'La clave % ya se usó con otros datos', p_clave; end if;
end $$;
revoke all on function public.fn_evento_misma_peticion(uuid, text) from public, anon, authenticated;

create or replace function public.fn_parada_cambiar_hora(p_clave uuid, p_parada_id bigint, p_cita_hora time without time zone, p_motivo text default null,
  p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_parada public.paradas; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('parada_cambiar_hora', p_parada_id, p_cita_hora, v_motivo)::text);
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    perform public.fn_evento_misma_peticion(p_clave, v_huella);
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  v_parada := public.fn_parada_para_cambiar(p_parada_id, v_quien.rol);
  if p_cita_hora is not distinct from v_parada.cita_hora then raise exception 'La hora es la misma'; end if;
  -- Misma parada (mismo id, mismo trabajo y mismo pedido): solo cambia la hora.
  update public.paradas set cita_hora = p_cita_hora where id = v_parada.id;
  perform public.fn_evento_registrar(
    p_clave, 'parada_cambiar_hora', 'paradas', v_parada.id::text,
    jsonb_build_object('salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id,
                       'antes', v_parada.cita_hora, 'despues', p_cita_hora, 'motivo', v_motivo, 'peticion', v_huella),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $$;

create or replace function public.fn_parada_cancelar(p_clave uuid, p_parada_id bigint, p_motivo text, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_parada public.paradas; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('parada_cancelar', p_parada_id, v_motivo)::text);
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    perform public.fn_evento_misma_peticion(p_clave, v_huella);
    return v_prev::bigint;
  end if;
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
                       'motivo', v_motivo, 'confirmacion_anterior', v_parada.confirmacion, 'cita_hora', v_parada.cita_hora, 'peticion', v_huella),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $$;
