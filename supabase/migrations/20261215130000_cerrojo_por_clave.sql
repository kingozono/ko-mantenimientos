-- SAT-KO · cerrojo por clave de operación (concurrencia sobre el esquema real, punto c de #412).
-- Antes: un reintento que llegaba mientras la primera petición con la misma clave seguía en curso no veía su evento,
-- intentaba repetir la operación y recibía un error de clave duplicada (los datos quedaban bien: un trabajo, un evento).
-- Ahora: fn_movil_enviar y fn_evento_existente (que llaman todas las operaciones idempotentes) toman un cerrojo de
-- transacción por clave; el segundo espera al primero y recibe su mismo resultado.
-- fn_evento_existente pasa de STABLE a VOLATILE para que, tras esperar, la consulta vea lo ya confirmado.
-- No toca fn_trabajo_abrir. Mismas firmas. create or replace conserva en cada función su modo y sus permisos:
-- fn_movil_enviar sigue siendo SECURITY DEFINER; fn_evento_existente sigue siendo SECURITY INVOKER (como antes de este
-- cambio, y sin permiso de ejecución para authenticated: solo la llaman otras funciones). Las dos conservan search_path vacío.
-- Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: reponer las dos definiciones anteriores (20261202110000_acceso_rls.sql / la última de fn_movil_enviar,
-- 20261213060000_auditoria_reintentos.sql), con fn_evento_existente otra vez STABLE.

CREATE OR REPLACE FUNCTION public.fn_evento_existente(p_clave uuid)
 RETURNS text
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
declare
  v     public.eventos;
  v_ctx text;
  v_op  text;
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno; el segundo ve lo que dejó el primero.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  if auth.uid() is not null and public.fn_mi_rol() is null then
    raise exception 'Usuario sin perfil activo';
  end if;
  select * into v from public.eventos e where e.clave_operacion = p_clave;
  if not found then
    return null;
  end if;
  get diagnostics v_ctx = pg_context;
  v_op := substring(split_part(v_ctx, E'\n', 2) from 'function (?:public\.)?fn_([a-z_]+)\(');
  if (auth.uid() is not null and v.autor is distinct from auth.uid())
     or (v_op is not null and v.tipo is distinct from v_op) then
    raise exception 'La clave % ya se usó en otra operación', p_clave;
  end if;
  return v.registro_id;
end $function$;

CREATE OR REPLACE FUNCTION public.fn_movil_enviar(p_clave uuid, p_operacion text, p_args jsonb, p_hecho_en timestamp with time zone, p_autor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_autor     uuid := coalesce(auth.uid(), p_autor);
  v_ev        public.eventos;
  v_trabajo   bigint;
  v_rect      bigint;
  v_cerrado   boolean := false;
  v_evento_id bigint;
  v_conf      bigint;
  v_res       jsonb;
  v_reenvio   boolean;
  v_huella    text := md5(jsonb_build_array(p_operacion, coalesce(p_args, '{}'::jsonb))::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno; el segundo ve lo que dejó el primero.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  if p_hecho_en is null then
    raise exception 'Falta la hora del dispositivo';
  end if;
  if auth.uid() is not null and public.fn_mi_rol() is null then
    raise exception 'Usuario sin perfil activo';
  end if;

  -- Reenvío: solo de la misma persona y la misma operación. Si quedó en conflicto, se devuelve el
  -- conflicto; si se aplicó, la operación devuelve su resultado sin repetirla y sin tocar el evento.
  select * into v_ev from public.eventos e where e.clave_operacion = p_clave;
  v_reenvio := found;
  if v_reenvio then
    if v_ev.autor is distinct from v_autor
       or (v_ev.tipo = 'movil_en_conflicto' and v_ev.datos ->> 'operacion' is distinct from p_operacion)
       or (v_ev.tipo <> 'movil_en_conflicto' and v_ev.tipo is distinct from p_operacion) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    -- #362 (P1-03): con la misma clave, el contenido tiene que ser el mismo. Idéntico: se devuelve lo que se
    -- devolvió la primera vez. Distinto (p. ej. otro trabajo): se rechaza, no se confirma algo que no se hizo.
    if (v_ev.tipo = 'movil_en_conflicto' and v_ev.datos -> 'args' is distinct from coalesce(p_args, '{}'::jsonb))
       or (v_ev.datos ? 'peticion_movil' and v_ev.datos ->> 'peticion_movil' is distinct from v_huella) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    if v_ev.tipo = 'movil_en_conflicto' then
      return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
        'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
    end if;
    if v_ev.datos ? 'peticion_movil' then
      return jsonb_build_object('estado', 'APLICADA', 'resultado', v_ev.datos -> 'resultado_movil', 'conflicto_id', null);
    end if;
  end if;

  if not v_reenvio then
    v_trabajo := public.fn_movil_trabajo(p_operacion, p_args);
    if v_trabajo is not null then
      -- Bloqueo del trabajo y búsqueda de rectificaciones y cierres de otras personas. Se hace en una
      -- función con permisos propios porque el técnico no ve los eventos de la oficina.
      select c.rectificacion_id, c.cerrado into v_rect, v_cerrado
      from public.fn_movil_conflicto(v_trabajo, p_hecho_en, v_autor) c;
      -- Con el trabajo ya bloqueado se vuelve a mirar la clave: si otra petición con la misma clave
      -- la registró mientras se esperaba, esta es un reenvío y devuelve lo mismo.
      select * into v_ev from public.eventos e where e.clave_operacion = p_clave;
      if found then
        if v_ev.autor is distinct from v_autor
           or (v_ev.tipo = 'movil_en_conflicto' and v_ev.datos ->> 'operacion' is distinct from p_operacion)
           or (v_ev.tipo <> 'movil_en_conflicto' and v_ev.tipo is distinct from p_operacion) then
          raise exception 'La clave % ya se usó en otra operación', p_clave;
        end if;
        -- #362 (P1-03): con la misma clave, el contenido tiene que ser el mismo. Idéntico: se devuelve lo que se
        -- devolvió la primera vez. Distinto (p. ej. otro trabajo): se rechaza, no se confirma algo que no se hizo.
        if (v_ev.tipo = 'movil_en_conflicto' and v_ev.datos -> 'args' is distinct from coalesce(p_args, '{}'::jsonb))
           or (v_ev.datos ? 'peticion_movil' and v_ev.datos ->> 'peticion_movil' is distinct from v_huella) then
          raise exception 'La clave % ya se usó con otros datos', p_clave;
        end if;
        if v_ev.tipo = 'movil_en_conflicto' then
          return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
            'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
        end if;
        if v_ev.datos ? 'peticion_movil' then
          return jsonb_build_object('estado', 'APLICADA', 'resultado', v_ev.datos -> 'resultado_movil', 'conflicto_id', null);
        end if;
        v_reenvio := true;
      elsif v_rect is not null or v_cerrado
            -- P0-04 (auditoría 13/12): una recogida que dice qué vio el técnico y ya no coincide con lo que hay en el
            -- cliente (ampliación, reducción, división; no sus propias identificaciones) no se aplica a ciegas.
            or (p_operacion = 'trabajo_recoger' and p_args ? 'filas'
                and not public.fn_recogida_seleccion_valida(v_trabajo, p_args -> 'filas', v_autor)) then
        insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
        values (p_clave, 'movil_en_conflicto', 'trabajos', v_trabajo::text,
                jsonb_build_object('operacion', p_operacion, 'args', coalesce(p_args, '{}'::jsonb),
                                   'motivo', case when v_rect is not null then 'RECTIFICADO'
                                                  when v_cerrado then 'CERRADO' else 'SELECCION_CAMBIADA' end),
                'MOVIL', v_autor, p_hecho_en)
        returning id into v_evento_id;
        insert into public.conflictos (trabajo_id, evento_movil_id, rectificacion_id)
        values (v_trabajo, v_evento_id, v_rect)
        returning id into v_conf;
        return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null, 'conflicto_id', v_conf);
      end if;
    end if;
  end if;

  -- La hora del dispositivo la guarda fn_evento_registrar al crear el evento; si la operación ya
  -- existía (reenvío, también simultáneo), devuelve su resultado y no se escribe nada.
  perform set_config('komto.hecho_en', p_hecho_en::text, true);
  v_res := public.fn_movil_ejecutar(p_clave, p_operacion, p_args, v_autor, 'MOVIL');
  perform set_config('komto.hecho_en', '', true);
  -- #362 (P1-03): la primera vez, el evento guarda la huella de la petición y su resultado, para los reintentos.
  if not v_reenvio then
    update public.eventos set datos = coalesce(datos, '{}'::jsonb)
           || jsonb_build_object('peticion_movil', v_huella, 'resultado_movil', coalesce(v_res, 'null'::jsonb))
     where clave_operacion = p_clave and not (coalesce(datos, '{}'::jsonb) ? 'peticion_movil');
  end if;
  return jsonb_build_object('estado', 'APLICADA', 'resultado', v_res, 'conflicto_id', null);
end $function$;
