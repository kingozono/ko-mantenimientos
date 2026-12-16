-- BD-14 (16/12/2026): sustituir un equipo en una REPARACIÓN SIN PLAN. Antes respondía «El equipo averiado ya no pertenece al centro y plan»: buscaba el centro
-- solo en planes y exigía el vínculo plan_equipos. Ahora:
--   · fn_trabajo_equipo_sustituir: el centro es el del plan o, sin plan, el del trabajo; sin plan, el equipo averiado debe estar activo en ese centro.
--   · fn_equipo_colocar_en_centro: sin plan (p_plan_id null) el equipo dejado queda en el centro y no se vincula a ningún plan.
--   Con plan, todo igual. (fn_trabajo_equipo_intercambiar es solo de mantenimiento, que siempre tiene plan: no cambia.)
-- Vuelta atrás: supabase/vueltas/vuelta_20261216020000_rep_sin_plan_sustituir.sql (repone las dos funciones; no toca datos).

CREATE OR REPLACE FUNCTION public.fn_equipo_colocar_en_centro(p_centro_id bigint, p_plan_id text, p_trabajo_id bigint, p_modelo text, p_modelo_id bigint, p_numero_serie text, p_fecha date, p_autor uuid, p_origen text, OUT equipo_colocado_id bigint, OUT centro_anterior_id bigint, OUT movimiento_id bigint)
 RETURNS record
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_equipo public.equipos;
  v_modelo_id bigint;
  v_modelo text;
  v_serie text := public.fn_equipo_normalizar(p_numero_serie);
  v_n integer;
  v_id bigint;
  v_vinculos bigint[];
  v_vinculo bigint;
begin
  if p_fecha is null or v_serie is null then
    raise exception 'Indica el modelo y el número de serie del equipo dejado';
  end if;
  if p_modelo_id is null then
    v_modelo_id := public.fn_equipo_modelo(p_modelo);
  else
    select m.id, m.nombre into v_modelo_id, v_modelo
      from public.modelos_equipos m where m.id = p_modelo_id and m.activo;
    if not found then raise exception 'El modelo no existe o está de baja'; end if;
  end if;
  if v_modelo_id is null then raise exception 'Indica el modelo del equipo dejado'; end if;
  if v_modelo is null then
    select m.nombre into v_modelo from public.modelos_equipos m where m.id = v_modelo_id and m.activo;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(152, 1);
  select count(*)::integer, min(e.id) into v_n, v_id from public.equipos e
    where e.activo and e.modelo_id = v_modelo_id and e.numero_serie_norm = v_serie;
  if v_n > 1 then raise exception 'Hay varios equipos activos con ese modelo y número de serie'; end if;
  if v_n = 0 then
    insert into public.equipos(centro_id, modelo, modelo_id, numero_serie, alta_desde, creado_por)
    values (p_centro_id, v_modelo, v_modelo_id, p_numero_serie,
      case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, p_autor)
    returning * into v_equipo;
  else
    select * into v_equipo from public.equipos where id = v_id for update;
    if exists (select 1 from public.plan_equipos pe
       where pe.plan_id = p_plan_id and pe.equipo_id = v_equipo.id and pe.baja_en is null) then
      raise exception 'El equipo dejado ya pertenece al plan';
    end if;
    if exists (select 1 from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
       where te.equipo_id = v_equipo.id and not te.anulado and t.estado = 'ABIERTO'
         and (p_trabajo_id is null or t.id <> p_trabajo_id)) then
      raise exception 'El equipo dejado está en otro trabajo abierto';
    end if;
    if v_equipo.centro_id is distinct from p_centro_id then
      centro_anterior_id := v_equipo.centro_id;
      update public.equipos set centro_id = p_centro_id where id = v_equipo.id;
      with bajas as (
        update public.plan_equipos pe set baja_en = greatest(pe.alta_en, p_fecha)
        where pe.equipo_id = v_equipo.id and pe.baja_en is null returning pe.id
      ) select coalesce(array_agg(id), '{}') into v_vinculos from bajas;
    end if;
  end if;

  equipo_colocado_id := v_equipo.id;
  -- Sin plan (una reparación sin plan) el equipo queda en el centro y no se vincula a ningún plan.
  if p_plan_id is not null then
    insert into public.plan_equipos(plan_id, equipo_id, alta_en)
    values (p_plan_id, equipo_colocado_id, p_fecha)
    on conflict (plan_id, equipo_id) where baja_en is null do nothing
    returning id into v_vinculo;
    if v_vinculo is null then
      select pe.id into v_vinculo from public.plan_equipos pe
        where pe.plan_id = p_plan_id and pe.equipo_id = equipo_colocado_id and pe.baja_en is null;
    end if;
  end if;

  if centro_anterior_id is not null then
    insert into public.equipos_revision
      (tipo, equipo_id, centro_anterior_id, centro_nuevo_id, trabajo_id, vinculos_anteriores, vinculo_nuevo_id)
    values ('MOVIMIENTO', equipo_colocado_id, centro_anterior_id, p_centro_id, p_trabajo_id,
      coalesce(v_vinculos, '{}'), v_vinculo)
    returning id into movimiento_id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fn_trabajo_equipo_sustituir(p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint, p_modelo text, p_numero_serie text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_modelo_id bigint DEFAULT NULL::bigint)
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
