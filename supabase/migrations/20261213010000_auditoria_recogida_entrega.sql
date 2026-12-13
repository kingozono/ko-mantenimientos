-- Auditoría Astra 6.3 (13/12/2026) · P0-04 y P0-06: recogida y entrega desde el móvil (#358).
--
-- P0-04 · La recogida anotada en el móvil recogía TODO lo que hubiera en el cliente al sincronizar, también los
--   equipos añadidos después (ampliación del alcance). Ahora el móvil manda lo que vio (`filas`: [{fila, cantidad}]).
--   Lo que cuenta son las UNIDADES que vio, no los números de fila: las identificaciones que el propio técnico
--   anotó sin cobertura (se envían antes que la recogida) parten bloques y crean filas nuevas, y no son un cambio
--   ajeno. «Suyas» = filas en el cliente cuyo último cambio es del mismo técnico.
--   · Coincide si en el cliente hay las mismas unidades que vio y ninguna fila que no viera y no sea suya.
--   · fn_movil_enviar: si no coincide (ampliación, reducción, división, cambios de la oficina), la anotación queda
--     en CONFLICTO («SELECCION_CAMBIADA») para que la decida la oficina.
--   · fn_trabajo_recoger con selección recoge, sin pasar nunca de las unidades vistas, primero las filas que vio y
--     después las suyas; nunca las añadidas por otros. Si no queda nada de lo que vio, no registra una recogida
--     vacía: lo dice y no aplica nada (la oficina puede descartarla).
--   · Sin `filas` (anotaciones anteriores, llamadas de la oficina): como hasta ahora (compatibilidad).
-- P0-06 · Una entrega desde la cola con la lista vacía (o sin lista) se convertía en «todo lo terminado». Ahora se
--   rechaza y no mueve nada. La llamada directa ya lo rechazaba.
-- Repositorio público: sin datos.

-- 1. Selección: formato y coincidencia (ver arriba). p_autor = el técnico que la anotó.
create function public.fn_recogida_seleccion_valida(p_trabajo_id bigint, p_filas jsonb, p_autor uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_filas is null or jsonb_typeof(p_filas) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_filas) x
                where jsonb_typeof(x) <> 'object' or jsonb_typeof(x -> 'fila') <> 'number' or jsonb_typeof(x -> 'cantidad') <> 'number'
                   or (x ->> 'cantidad')::numeric < 1) then
    raise exception 'La recogida trae una selección de equipos que no se entiende';
  end if;
  return (select coalesce(sum((x ->> 'cantidad')::integer), 0) from jsonb_array_elements(p_filas) x)
         = (select coalesce(sum(te.cantidad), 0) from public.trabajo_equipos te
             where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE')
     and not exists (
       select 1 from public.trabajo_equipos te
        where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
          and te.actualizado_por is distinct from p_autor
          and not exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id));
end $$;
revoke all on function public.fn_recogida_seleccion_valida(bigint, jsonb, uuid) from public, anon, authenticated;

-- 2. Recoger: con selección, solo esas filas (misma cantidad y aún en el cliente). Sin selección, como antes.
drop function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text);
create function public.fn_trabajo_recoger(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_autor uuid default null, p_origen text default 'OFICINA', p_filas jsonb default null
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
  v_sel  integer;
  v_uds  integer;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return 0;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);
  if p_filas is not null then
    perform public.fn_recogida_seleccion_valida(p_trabajo_id, p_filas, p_autor);   -- valida el formato
    select coalesce(sum((x ->> 'cantidad')::integer), 0) into v_sel from jsonb_array_elements(p_filas) x;
  end if;

  with candidatas as (
    select te.id, te.cantidad,
           exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id) as vista
      from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
  ), elegidas as (
    select c.id from (
      select c.id, c.cantidad, sum(c.cantidad) over (order by c.vista desc, c.id) as acumulado
        from candidatas c
       where p_filas is not null
         and (c.vista or exists (select 1 from public.trabajo_equipos te
                                  where te.id = c.id and te.actualizado_por is not distinct from p_autor))
    ) c where c.acumulado <= v_sel
  ), movidas as (
    update public.trabajo_equipos te
       set situacion = 'RECOGIDO', actualizado_por = p_autor, actualizado_en = now()
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
       and (p_filas is null or te.id in (select id from elegidas))
    returning te.id, te.equipo_id, te.cantidad)
  select count(*)::integer,
         coalesce(jsonb_agg(jsonb_build_object('fila', m.id, 'equipo_id', m.equipo_id, 'cantidad', m.cantidad) order by m.id), '[]'::jsonb),
         coalesce(sum(m.cantidad), 0)::integer
    into v_n, v_eq, v_uds
    from movidas m;

  if p_filas is not null and v_uds = 0 then
    raise exception 'No queda en el cliente ninguno de los equipos que vio el técnico: no se ha recogido nada';
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_recoger', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('fecha', p_fecha, 'filas', v_n, 'equipos', v_eq)
      || case when p_filas is null then '{}'::jsonb
              else jsonb_build_object('seleccion', p_filas, 'omitidas', v_sel - v_uds) end,
    p_origen, p_autor);
  return v_n;
end $$;
revoke all on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text, jsonb) from public, anon;
grant execute on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text, jsonb) to authenticated;

-- 3. Cola del móvil: la recogida pasa su selección; la entrega exige una lista de filas no vacía (P0-06).
--    Se reescribe entera (igual que en 20261207180000_mantenimiento_centro.sql salvo esas dos operaciones).
create or replace function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen,
      case when a ? 'filas' then a->'filas' end));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_terminar' then return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen));
    when 'trabajo_equipo_situacion' then perform public.fn_trabajo_equipo_situacion(p_clave,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',a->>'nota',p_autor,p_origen); return null;
    when 'trabajo_registrar_resultado' then return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(a->>'completo')::boolean,(a->>'periodicidad_confirmada')::smallint,a->>'notas',p_autor,p_origen));
    when 'trabajo_entregar' then
      if jsonb_typeof(a->'filas') is distinct from 'array' or jsonb_array_length(a->'filas') = 0 then
        raise exception 'La entrega no indica qué equipos se entregan: no se ha entregado nada. Vuelve a registrarla eligiendo los equipos';
      end if;
      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'rectificar' then return to_jsonb(public.fn_rectificar(p_clave,a->>'tabla',(a->>'registro_id')::bigint,a->>'motivo',coalesce(a->>'situacion','EN_TALLER'),p_autor,p_origen));
    when 'parada_posponer' then return to_jsonb(public.fn_parada_posponer(p_clave,(a->>'parada_id')::bigint,a->>'motivo',a->>'notas',p_autor,p_origen));
    when 'trabajo_recibir' then return to_jsonb(public.fn_trabajo_recibir(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'cantidad')::integer,a->>'origen_entrada',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$$;
revoke execute on function public.fn_movil_ejecutar(uuid, text, jsonb, uuid, text) from authenticated;

-- 4. Envío desde el móvil: igual que en 20261202110000_acceso_rls.sql, más el conflicto «SELECCION_CAMBIADA».
create or replace function public.fn_movil_enviar(
  p_clave uuid, p_operacion text, p_args jsonb, p_hecho_en timestamptz,
  p_autor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
begin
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
    if v_ev.tipo = 'movil_en_conflicto' then
      return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
        'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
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
        if v_ev.tipo = 'movil_en_conflicto' then
          return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
            'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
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
  return jsonb_build_object('estado', 'APLICADA', 'resultado', v_res, 'conflicto_id', null);
end $$;

