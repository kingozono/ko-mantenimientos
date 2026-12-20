-- BD-17 (16/12/2026; decisiones del administrador, 10:23 y 10:28): el equipo que se deja en una sustitución o un intercambio HEREDA la cobertura del plan, y esa
-- cobertura se ELIGE.
--   «UN EQUIPO SUSTITUIDO ... SI HEREDA LA COBERTURA DEL PLAN»  y  «QUE SEA FLEXIBLE, UN EQUIPO DE PRESTAMO PUEDE SER PERMANENTE O SOLO TEMPORAL».
-- Hasta ahora el equipo retirado perdía sus vínculos de plan_equipos y el sustituto no los recibía (el centro se quedaba sin cobertura en esa unidad sin que nadie
-- se enterase; en una reparación sin plan, ni siquiera el del plan del trabajo existía). Es el P1 de #510.
--
-- fn_trabajo_equipo_sustituir y fn_trabajo_equipo_intercambiar reciben un parámetro NUEVO y OBLIGATORIO, p_cobertura, SIN valor por defecto (va justo detrás de los
-- parámetros sin defecto; los demás conservan su orden y sus defectos):
--   · 'SE_QUEDA': el equipo dejado hereda los vínculos de plan_equipos del retirado (alta con la fecha del cambio en todos sus planes activos); el retirado sale con
--     la misma fecha de baja (como hasta ahora).
--   · 'TEMPORAL': préstamo; no entra en ningún plan y queda marcado equipos.en_alquiler = true. El retirado sale igual.
--   · Cualquier otro valor, o null, es un error que pide la decisión. Nada se deduce.
-- Fecha efectiva única: el retirado sale y el sustituto entra el MISMO día; si la fecha es anterior al alta de algún vínculo del retirado, se rechaza (el evento guarda fecha_efectiva). Un SE_QUEDA quita la marca de préstamo (en_alquiler = false) del equipo que se queda.
-- El evento (trabajo_equipo_sustituir / trabajo_equipo_intercambiar) registra cobertura, planes_heredados, vinculos_heredados y en_alquiler: se ve por qué un equipo
-- está en un plan en el que nunca se dio de alta a mano. fn_movil_ejecutar pasa «cobertura» de la cola. La cola de un móvil que aún no la envíe fallará
-- pidiendo la decisión. CONDICIÓN DE COMPATIBILIDAD ANTES DEL DESPLIEGUE (P1-3 del dictamen):
--   1. Se despliega ANTES la app que envía «cobertura» (la pantalla de cambiar equipo tiene que pedir la elección) y se aplica después esta migración.
--   2. Antes de aplicarla se comprueba que no quedan en los móviles operaciones de sustituir o intercambiar sin enviar (cola vaciada).
--   3. Si aun así llega una antigua, el servidor la RECHAZA entera, sin evento ni cambios, y su clave queda libre: la cola la deja como RECHAZADA y visible. Se recupera con
--      la MISMA clave y los mismos datos más «cobertura» (la identidad de la operación es su clave): se aplica una sola vez y los reenvíos devuelven «aplicada» (088, 43-49).
--   No hay valor por defecto (decisión del administrador): la operación antigua no se completa sola, hay que decidir la cobertura de cada una.
--   Dependencia: esta migración parte de las funciones de la 20261216020000 (#510, reparación sin plan: centro del trabajo y colocación sin plan), que repone al volver atrás;
--   por eso la 020000 va antes, y su vuelta después de la de esta.
-- Reversible en los dos sentidos sin deshacer nada: un temporal que se queda y un permanente que se recupera piden dos operaciones sueltas (alta o baja de un equipo
-- en un plan, y la marca de préstamo) que HOY NO existen como función: queda dicho en el PR.
-- Vuelta atrás: supabase/vueltas/vuelta_20261216120000_sustituto_cobertura.sql (no toca datos; las marcas y vínculos ya creados se quedan).

drop function public.fn_trabajo_equipo_sustituir(uuid, bigint, bigint, bigint, text, text, uuid, text, bigint);
drop function public.fn_trabajo_equipo_intercambiar(uuid, bigint, bigint, bigint, text, text, date, uuid, text, bigint);

create function public.fn_trabajo_equipo_sustituir(p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint, p_modelo text, p_numero_serie text, p_cobertura text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_modelo_id bigint DEFAULT NULL::bigint)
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
  v_planes text[];
  v_heredados bigint[] := '{}';
  v_ef date;
  v_fecha date := coalesce(
    (nullif(current_setting('komto.hecho_en', true), '')::timestamptz at time zone 'Europe/Madrid')::date,
    (now() at time zone 'Europe/Madrid')::date);
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then
    raise exception 'Perfil sin permiso para sustituir equipos';
  end if;
  -- BD-17: la cobertura del plan se ELIGE, no se deduce. Sin valor por defecto: cualquier valor por defecto reproduce un defecto (si no hereda, el centro
  -- pierde la cobertura de esa unidad sin que nadie se entere; si hereda, un préstamo temporal se queda colado en el plan para siempre).
  if p_cobertura is null or p_cobertura not in ('SE_QUEDA', 'TEMPORAL') then
    raise exception 'Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)';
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
  -- Fecha efectiva ÚNICA (P1-2 del dictamen): baja del retirado y alta del sustituto usan la misma. Si el alta de algún vínculo del retirado es posterior a la fecha del
  -- cambio, la entrada es incoherente y se RECHAZA (no se arregla por detrás con greatest).
  v_ef := v_fecha;
  if exists (select 1 from public.plan_equipos pe where pe.equipo_id = p_equipo_retirado_id and pe.baja_en is null and pe.alta_en > v_ef) then
    raise exception 'La fecha del cambio (%) es anterior al alta del equipo retirado en un plan (%): corrige la fecha', v_ef,
      (select max(pe.alta_en) from public.plan_equipos pe where pe.equipo_id = p_equipo_retirado_id and pe.baja_en is null);
  end if;
  select c.equipo_colocado_id, c.centro_anterior_id, c.movimiento_id
    into v_nuevo, v_centro_anterior, v_movimiento
    from public.fn_equipo_colocar_en_centro(v_centro, case when p_cobertura = 'SE_QUEDA' then v_trabajo.plan_id end, p_trabajo_id,
      p_modelo, p_modelo_id, p_numero_serie, v_ef, v_quien.autor, p_origen) c;
  if v_nuevo = p_equipo_retirado_id then raise exception 'El equipo de sustitución debe ser distinto del averiado'; end if;
  if exists (select 1 from public.trabajo_equipos te where te.trabajo_id=p_trabajo_id
      and te.id<>p_trabajo_equipo_id and te.equipo_id=v_nuevo and not te.anulado) then
    raise exception 'El equipo de sustitución ya está en el trabajo';
  end if;
  with bajas as (
    update public.plan_equipos set baja_en = v_ef
    where equipo_id = p_equipo_retirado_id and baja_en is null returning id, plan_id
  ) select coalesce(array_agg(id), '{}'), coalesce(array_agg(distinct plan_id), '{}') into v_vinculos, v_planes from bajas;
  if p_cobertura = 'SE_QUEDA' then
    -- Hereda los vínculos del retirado (de todos sus planes activos, con la fecha del cambio). El del plan del trabajo ya lo dejó fn_equipo_colocar_en_centro.
    with nuevos as (
      insert into public.plan_equipos (plan_id, equipo_id, alta_en)
      select pl, v_nuevo, v_ef from unnest(v_planes) pl
      on conflict (plan_id, equipo_id) where baja_en is null do nothing
      returning id
    ) select coalesce(array_agg(id), '{}') into v_heredados from nuevos;
    -- P1-1 del dictamen: un equipo que estuvo de préstamo y ahora se queda deja de ser préstamo.
    update public.equipos set en_alquiler = false where id = v_nuevo and en_alquiler;
  else
    -- Temporal: no entra en ningún plan y queda marcado como préstamo.
    update public.equipos set en_alquiler = true where id = v_nuevo;
  end if;
  update public.equipos set centro_id = null where id = p_equipo_retirado_id;
  update public.trabajos set donde_se_hace = 'TALLER' where id = p_trabajo_id;
  update public.trabajo_equipos set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
    where id = p_trabajo_equipo_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_equipo_sustituir', 'trabajo_equipos', p_trabajo_equipo_id::text,
    jsonb_build_object('trabajo_id',p_trabajo_id,'plan_id',v_trabajo.plan_id,'equipo_averiado_id',p_equipo_retirado_id,
      'equipo_dejado_id',v_nuevo,'centro_anterior_id',v_centro_anterior,'centro_id',v_centro,
      'vinculos_retirados',v_vinculos,'movimiento_id',v_movimiento,'renueva_plan',false,
      'cobertura',p_cobertura,'fecha_efectiva',v_ef,'planes_heredados',case when p_cobertura = 'SE_QUEDA' then to_jsonb(v_planes) else '[]'::jsonb end,'vinculos_heredados',to_jsonb(v_heredados),'en_alquiler',p_cobertura = 'TEMPORAL'),p_origen,v_quien.autor);
  return p_trabajo_equipo_id;
end;
$function$;

create function public.fn_trabajo_equipo_intercambiar(p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint, p_modelo text, p_numero_serie text, p_fecha date, p_cobertura text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_modelo_id bigint DEFAULT NULL::bigint)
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
  v_planes text[];
  v_heredados bigint[] := '{}';
  v_ef date;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then
    raise exception 'Perfil sin permiso para intercambiar equipos';
  end if;
  -- BD-17: la cobertura del plan se ELIGE, no se deduce. Sin valor por defecto: cualquier valor por defecto reproduce un defecto (si no hereda, el centro
  -- pierde la cobertura de esa unidad sin que nadie se entere; si hereda, un préstamo temporal se queda colado en el plan para siempre).
  if p_cobertura is null or p_cobertura not in ('SE_QUEDA', 'TEMPORAL') then
    raise exception 'Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)';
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
  -- Fecha efectiva ÚNICA (P1-2 del dictamen): baja del retirado y alta del sustituto usan la misma. Si el alta de algún vínculo del retirado es posterior a la fecha del
  -- cambio, la entrada es incoherente y se RECHAZA (no se arregla por detrás con greatest).
  v_ef := p_fecha;
  if exists (select 1 from public.plan_equipos pe where pe.equipo_id = p_equipo_retirado_id and pe.baja_en is null and pe.alta_en > v_ef) then
    raise exception 'La fecha del cambio (%) es anterior al alta del equipo retirado en un plan (%): corrige la fecha', v_ef,
      (select max(pe.alta_en) from public.plan_equipos pe where pe.equipo_id = p_equipo_retirado_id and pe.baja_en is null);
  end if;
  select c.equipo_colocado_id, c.centro_anterior_id, c.movimiento_id
    into v_nuevo, v_centro_anterior, v_movimiento
    from public.fn_equipo_colocar_en_centro(v_centro, case when p_cobertura = 'SE_QUEDA' then v_trabajo.plan_id end, p_trabajo_id,
      p_modelo, p_modelo_id, p_numero_serie, v_ef, v_quien.autor, p_origen) c;
  if v_nuevo = p_equipo_retirado_id then raise exception 'El equipo dejado debe ser distinto del retirado'; end if;
  if exists (select 1 from public.trabajo_equipos te where te.trabajo_id=p_trabajo_id
      and te.id<>p_trabajo_equipo_id and te.equipo_id=v_nuevo and not te.anulado) then
    raise exception 'El equipo dejado ya está en el trabajo';
  end if;
  with bajas as (
    update public.plan_equipos set baja_en = v_ef
    where equipo_id = p_equipo_retirado_id and baja_en is null returning id, plan_id
  ) select coalesce(array_agg(id), '{}'), coalesce(array_agg(distinct plan_id), '{}') into v_vinculos, v_planes from bajas;
  if p_cobertura = 'SE_QUEDA' then
    -- Hereda los vínculos del retirado (de todos sus planes activos, con la fecha del cambio). El del plan del trabajo ya lo dejó fn_equipo_colocar_en_centro.
    with nuevos as (
      insert into public.plan_equipos (plan_id, equipo_id, alta_en)
      select pl, v_nuevo, v_ef from unnest(v_planes) pl
      on conflict (plan_id, equipo_id) where baja_en is null do nothing
      returning id
    ) select coalesce(array_agg(id), '{}') into v_heredados from nuevos;
    -- P1-1 del dictamen: un equipo que estuvo de préstamo y ahora se queda deja de ser préstamo.
    update public.equipos set en_alquiler = false where id = v_nuevo and en_alquiler;
  else
    -- Temporal: no entra en ningún plan y queda marcado como préstamo.
    update public.equipos set en_alquiler = true where id = v_nuevo;
  end if;
  update public.equipos set centro_id = null where id = p_equipo_retirado_id;
  update public.trabajo_equipos set equipo_id = v_nuevo, retirado_equipo_id = p_equipo_retirado_id,
    situacion = 'ENTREGADO', terminado_en = p_fecha, entregado_en = p_fecha,
    actualizado_por = v_quien.autor, actualizado_en = now()
    where id = p_trabajo_equipo_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_equipo_intercambiar', 'trabajo_equipos', p_trabajo_equipo_id::text,
    jsonb_build_object('trabajo_id',p_trabajo_id,'plan_id',v_trabajo.plan_id,'retirado_equipo_id',p_equipo_retirado_id,
      'equipo_dejado_id',v_nuevo,'fecha_visita',p_fecha,'centro_anterior_id',v_centro_anterior,
      'centro_id',v_centro,'vinculos_retirados',v_vinculos,'movimiento_id',v_movimiento,
      'cobertura',p_cobertura,'fecha_efectiva',v_ef,'planes_heredados',case when p_cobertura = 'SE_QUEDA' then to_jsonb(v_planes) else '[]'::jsonb end,'vinculos_heredados',to_jsonb(v_heredados),'en_alquiler',p_cobertura = 'TEMPORAL'),p_origen,v_quien.autor);
  return p_trabajo_equipo_id;
end;
$function$;

revoke all on function public.fn_trabajo_equipo_sustituir(uuid, bigint, bigint, bigint, text, text, text, uuid, text, bigint) from public, anon;
grant execute on function public.fn_trabajo_equipo_sustituir(uuid, bigint, bigint, bigint, text, text, text, uuid, text, bigint) to authenticated;
revoke all on function public.fn_trabajo_equipo_intercambiar(uuid, bigint, bigint, bigint, text, text, date, text, uuid, text, bigint) from public, anon;
grant execute on function public.fn_trabajo_equipo_intercambiar(uuid, bigint, bigint, bigint, text, text, date, text, uuid, text, bigint) to authenticated;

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
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,a->>'cobertura',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',a->>'cobertura',p_autor,p_origen,(a->>'modelo_id')::bigint));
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
