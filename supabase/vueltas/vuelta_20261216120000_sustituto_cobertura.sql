-- Vuelta atrás de 20261216120000_sustituto_cobertura.sql (BD-17). No rehúsa nunca ni toca datos: repone las funciones tal como estaban (sin p_cobertura) y la cola
-- del móvil. Las marcas equipos.en_alquiler y los vínculos plan_equipos creados por la herencia se quedan (son datos; el evento dice cuáles).

drop function public.fn_trabajo_equipo_sustituir(uuid, bigint, bigint, bigint, text, text, text, uuid, text, bigint);
drop function public.fn_trabajo_equipo_intercambiar(uuid, bigint, bigint, bigint, text, text, date, text, uuid, text, bigint);

create function public.fn_trabajo_equipo_sustituir(p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint, p_modelo text, p_numero_serie text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_modelo_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien record;
  v_prev text;
  v_trabajo public.trabajos;
  v_fila public.trabajo_equipos;
  v_centro bigint;
  v_nuevo bigint;
  v_centro_anterior bigint;
  v_movimiento bigint;
  v_vinculos bigint[];
  v_fecha date := coalesce(
    (nullif(current_setting('komto.hecho_en', true), '')::timestamptz at time zone 'Europe/Madrid')::date,
    (now() at time zone 'Europe/Madrid')::date);
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then
    raise exception 'Perfil sin permiso para sustituir equipos';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  if v_trabajo.tipo <> 'REPARACION' then raise exception 'La sustitución requiere un trabajo de reparación'; end if;
  perform pg_catalog.pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_fila from public.trabajo_equipos te
    where te.id = p_trabajo_equipo_id and te.trabajo_id = p_trabajo_id and not te.anulado for update;
  if not found or v_fila.equipo_id is distinct from p_equipo_retirado_id then
    raise exception 'La fila no corresponde al equipo averiado';
  end if;
  -- Centro del trabajo: el de su plan o, si no tiene plan (reparación sin plan), el suyo propio.
  v_centro := coalesce((select p.centro_id from public.planes p where p.id = v_trabajo.plan_id), v_trabajo.centro_id);
  if v_trabajo.plan_id is null then
    if v_centro is null or not exists (select 1 from public.equipos e
        where e.id=p_equipo_retirado_id and e.activo and e.centro_id=v_centro) then
      raise exception 'El equipo averiado ya no pertenece al centro del trabajo';
    end if;
  elsif not exists (select 1 from public.equipos e join public.plan_equipos pe on pe.equipo_id=e.id
      where e.id=p_equipo_retirado_id and e.activo and e.centro_id=v_centro
        and pe.plan_id=v_trabajo.plan_id and pe.baja_en is null) then
    raise exception 'El equipo averiado ya no pertenece al centro y plan';
  end if;
  select c.equipo_colocado_id, c.centro_anterior_id, c.movimiento_id
    into v_nuevo, v_centro_anterior, v_movimiento
    from public.fn_equipo_colocar_en_centro(v_centro, v_trabajo.plan_id, p_trabajo_id,
      p_modelo, p_modelo_id, p_numero_serie, v_fecha, v_quien.autor, p_origen) c;
  if v_nuevo = p_equipo_retirado_id then raise exception 'El equipo de sustitución debe ser distinto del averiado'; end if;
  if exists (select 1 from public.trabajo_equipos te where te.trabajo_id=p_trabajo_id
      and te.id<>p_trabajo_equipo_id and te.equipo_id=v_nuevo and not te.anulado) then
    raise exception 'El equipo de sustitución ya está en el trabajo';
  end if;
  with bajas as (
    update public.plan_equipos set baja_en = greatest(alta_en, v_fecha)
    where equipo_id = p_equipo_retirado_id and baja_en is null returning id
  ) select coalesce(array_agg(id), '{}') into v_vinculos from bajas;
  update public.equipos set centro_id = null where id = p_equipo_retirado_id;
  update public.trabajos set donde_se_hace = 'TALLER' where id = p_trabajo_id;
  update public.trabajo_equipos set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
    where id = p_trabajo_equipo_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_equipo_sustituir', 'trabajo_equipos', p_trabajo_equipo_id::text,
    jsonb_build_object('trabajo_id',p_trabajo_id,'plan_id',v_trabajo.plan_id,'equipo_averiado_id',p_equipo_retirado_id,
      'equipo_dejado_id',v_nuevo,'centro_anterior_id',v_centro_anterior,'centro_id',v_centro,
      'vinculos_retirados',v_vinculos,'movimiento_id',v_movimiento,'renueva_plan',false),p_origen,v_quien.autor);
  return p_trabajo_equipo_id;
end;
$function$;

create function public.fn_trabajo_equipo_intercambiar(p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint, p_modelo text, p_numero_serie text, p_fecha date, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_modelo_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien record;
  v_prev text;
  v_trabajo public.trabajos;
  v_fila public.trabajo_equipos;
  v_centro bigint;
  v_nuevo bigint;
  v_centro_anterior bigint;
  v_movimiento bigint;
  v_vinculos bigint[];
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then
    raise exception 'Perfil sin permiso para intercambiar equipos';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  if v_trabajo.tipo <> 'MANTENIMIENTO' then raise exception 'El intercambio requiere un trabajo de mantenimiento'; end if;
  perform pg_catalog.pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_fila from public.trabajo_equipos te
    where te.id = p_trabajo_equipo_id and te.trabajo_id = p_trabajo_id and not te.anulado for update;
  if not found or v_fila.equipo_id is distinct from p_equipo_retirado_id
     or v_fila.situacion in ('TERMINADO', 'ENTREGADO') then
    raise exception 'La fila no corresponde al equipo que se va a intercambiar';
  end if;
  select p.centro_id into v_centro from public.planes p where p.id = v_trabajo.plan_id;
  if not exists (select 1 from public.equipos e join public.plan_equipos pe on pe.equipo_id=e.id
      where e.id=p_equipo_retirado_id and e.activo and e.centro_id=v_centro
        and pe.plan_id=v_trabajo.plan_id and pe.baja_en is null) then
    raise exception 'El equipo retirado ya no pertenece al centro y plan';
  end if;
  select c.equipo_colocado_id, c.centro_anterior_id, c.movimiento_id
    into v_nuevo, v_centro_anterior, v_movimiento
    from public.fn_equipo_colocar_en_centro(v_centro, v_trabajo.plan_id, p_trabajo_id,
      p_modelo, p_modelo_id, p_numero_serie, p_fecha, v_quien.autor, p_origen) c;
  if v_nuevo = p_equipo_retirado_id then raise exception 'El equipo dejado debe ser distinto del retirado'; end if;
  if exists (select 1 from public.trabajo_equipos te where te.trabajo_id=p_trabajo_id
      and te.id<>p_trabajo_equipo_id and te.equipo_id=v_nuevo and not te.anulado) then
    raise exception 'El equipo dejado ya está en el trabajo';
  end if;
  with bajas as (
    update public.plan_equipos set baja_en = greatest(alta_en, p_fecha)
    where equipo_id = p_equipo_retirado_id and baja_en is null returning id
  ) select coalesce(array_agg(id), '{}') into v_vinculos from bajas;
  update public.equipos set centro_id = null where id = p_equipo_retirado_id;
  update public.trabajo_equipos set equipo_id = v_nuevo, retirado_equipo_id = p_equipo_retirado_id,
    situacion = 'ENTREGADO', terminado_en = p_fecha, entregado_en = p_fecha,
    actualizado_por = v_quien.autor, actualizado_en = now()
    where id = p_trabajo_equipo_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_equipo_intercambiar', 'trabajo_equipos', p_trabajo_equipo_id::text,
    jsonb_build_object('trabajo_id',p_trabajo_id,'plan_id',v_trabajo.plan_id,'retirado_equipo_id',p_equipo_retirado_id,
      'equipo_dejado_id',v_nuevo,'fecha_visita',p_fecha,'centro_anterior_id',v_centro_anterior,
      'centro_id',v_centro,'vinculos_retirados',v_vinculos,'movimiento_id',v_movimiento),p_origen,v_quien.autor);
  return p_trabajo_equipo_id;
end;
$function$;

revoke all on function public.fn_trabajo_equipo_sustituir(uuid, bigint, bigint, bigint, text, text, uuid, text, bigint) from public, anon;
grant execute on function public.fn_trabajo_equipo_sustituir(uuid, bigint, bigint, bigint, text, text, uuid, text, bigint) to authenticated;
revoke all on function public.fn_trabajo_equipo_intercambiar(uuid, bigint, bigint, bigint, text, text, date, uuid, text, bigint) from public, anon;
grant execute on function public.fn_trabajo_equipo_intercambiar(uuid, bigint, bigint, bigint, text, text, date, uuid, text, bigint) to authenticated;

create or replace function public.fn_movil_ejecutar(p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  -- #310: la visita desde la que se hizo la operación (opcional) pasa a los datos del evento, SOLO si es de una salida
  -- de quien registra (o si registra oficina/administración). Una visita ajena no se guarda (P1 sobre 2335fa5).
  perform set_config('komto.parada_id', coalesce((
    select p.id::text
      from public.paradas p
      join public.salidas s on s.id = p.salida_id
     where a ->> 'parada_id' ~ '^[0-9]+$'
       and p.id = (a ->> 'parada_id')::bigint
       and (s.tecnico_id = p_autor
            or exists (select 1 from public.usuarios u
                        where u.id = p_autor and u.activo and u.rol in ('administracion', 'oficina')))), ''), true);
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen,
      (a->>'centro_id')::bigint,(a->>'trabajo_origen_id')::bigint));
    when 'trabajo_terminar' then return to_jsonb(public.fn_trabajo_terminar(p_clave,(a->>'trabajo_id')::bigint,a->>'nota',a->>'resuelto',(a->>'con_cargo')::boolean,(a->>'fecha')::date,(a->>'fecha_envio')::date,a->>'resultado',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen,a->'equipos_nuevos',(a->>'cantidad')::integer));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen,
      case when a ? 'filas' then a->'filas' end));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',(a->>'cantidad')::integer));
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
    when 'salida_reordenar' then return to_jsonb(public.fn_salida_reordenar(p_clave,(a->>'salida_id')::bigint,
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'antes') with ordinality t(x, o)),
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'nuevo') with ordinality t(x, o)),p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$function$;
