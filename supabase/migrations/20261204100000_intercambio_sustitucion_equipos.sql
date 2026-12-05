-- KO-MTO · Encargo #177 · Intercambio en mantenimiento y sustitución en incidencia.
-- El almacén se representa con equipos.centro_id IS NULL; no se mantiene inventario ni estado.
-- Las operaciones llegan por fn_movil_enviar y son idempotentes por clave.

alter table public.equipos alter column centro_id drop not null;
alter table public.trabajo_equipos
  add column retirado_equipo_id bigint references public.equipos(id),
  add constraint trabajo_equipos_retirado_distinto check (
    retirado_equipo_id is null or (equipo_id is not null and retirado_equipo_id <> equipo_id)
  );

-- Un técnico no enumera el almacén (centro_id is null). Solo ve un equipo en almacén cuando
-- aparece, como equipo o como retirado, en una fila no anulada de un trabajo suyo o sin asignar:
-- así sigue viendo el averiado o el retirado de su propia visita (taller y recogida lo leen).
drop policy tecnico_lee on public.equipos;
create policy tecnico_lee on public.equipos for select to authenticated
  using ((select public.fn_es_tecnico()) and (
    centro_id is not null
    or exists (
      select 1 from public.trabajo_equipos te
      where (te.equipo_id = equipos.id or te.retirado_equipo_id = equipos.id)
        and not te.anulado
        and public.fn_trabajo_es_mio(te.trabajo_id)
    )
  ));
drop policy tecnico_lee on public.plan_equipos;
create policy tecnico_lee on public.plan_equipos for select to authenticated
  using ((select public.fn_es_tecnico()) and exists (
    select 1 from public.equipos e where e.id = equipo_id and e.centro_id is not null
  ));

-- Coloca un equipo identificado en un centro y en el plan. Si viene de otro centro, guarda
-- el movimiento para que oficina lo confirme en la bandeja de identidad (#152).
create function public.fn_equipo_colocar_en_centro(
  p_centro_id bigint, p_plan_id text, p_trabajo_id bigint, p_modelo text,
  p_modelo_id bigint, p_numero_serie text, p_fecha date, p_autor uuid, p_origen text,
  out equipo_colocado_id bigint, out centro_anterior_id bigint, out movimiento_id bigint
)
returns record language plpgsql security definer set search_path = '' as $$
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
  insert into public.plan_equipos(plan_id, equipo_id, alta_en)
  values (p_plan_id, equipo_colocado_id, p_fecha)
  on conflict (plan_id, equipo_id) where baja_en is null do nothing
  returning id into v_vinculo;
  if v_vinculo is null then
    select pe.id into v_vinculo from public.plan_equipos pe
      where pe.plan_id = p_plan_id and pe.equipo_id = equipo_colocado_id and pe.baja_en is null;
  end if;

  if centro_anterior_id is not null then
    insert into public.equipos_revision
      (tipo, equipo_id, centro_anterior_id, centro_nuevo_id, trabajo_id, vinculos_anteriores, vinculo_nuevo_id)
    values ('MOVIMIENTO', equipo_colocado_id, centro_anterior_id, p_centro_id, p_trabajo_id,
      coalesce(v_vinculos, '{}'), v_vinculo)
    returning id into movimiento_id;
  end if;
end;
$$;
revoke all on function public.fn_equipo_colocar_en_centro(bigint, text, bigint, text, bigint, text, date, uuid, text)
  from public, anon, authenticated;

create function public.fn_trabajo_equipo_intercambiar(
  p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint,
  p_modelo text, p_numero_serie text, p_fecha date,
  p_autor uuid default null, p_origen text default 'OFICINA', p_modelo_id bigint default null
)
returns bigint language plpgsql security definer set search_path = '' as $$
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
$$;
revoke all on function public.fn_trabajo_equipo_intercambiar(uuid,bigint,bigint,bigint,text,text,date,uuid,text,bigint)
  from public, anon;
grant execute on function public.fn_trabajo_equipo_intercambiar(uuid,bigint,bigint,bigint,text,text,date,uuid,text,bigint)
  to authenticated;

create function public.fn_trabajo_equipo_sustituir(
  p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint,
  p_modelo text, p_numero_serie text, p_autor uuid default null,
  p_origen text default 'OFICINA', p_modelo_id bigint default null
)
returns bigint language plpgsql security definer set search_path = '' as $$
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
  select p.centro_id into v_centro from public.planes p where p.id = v_trabajo.plan_id;
  if not exists (select 1 from public.equipos e join public.plan_equipos pe on pe.equipo_id=e.id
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
$$;
revoke all on function public.fn_trabajo_equipo_sustituir(uuid,bigint,bigint,bigint,text,text,uuid,text,bigint)
  from public, anon;
grant execute on function public.fn_trabajo_equipo_sustituir(uuid,bigint,bigint,bigint,text,text,uuid,text,bigint)
  to authenticated;

-- Extiende el resolvedor de destino para permitir que la puerta móvil valide ambas operaciones.
create or replace function public.fn_movil_trabajo(p_operacion text, p_args jsonb)
returns bigint language plpgsql stable security invoker set search_path = '' as $fn_resolver$
declare v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir' then return null;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar',
         'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir' then
      return (p_args ->> 'trabajo_id')::bigint;
    when 'trabajo_equipo_terminar', 'trabajo_equipo_situacion' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint;
    when 'rectificar' then
      if p_args ->> 'tabla' = 'trabajo_equipos' then
        select te.trabajo_id into v_destino from public.trabajo_equipos te
         where te.id = (p_args ->> 'registro_id')::bigint;
      elsif p_args ->> 'tabla' = 'servicios' then
        select sv.trabajo_id into v_destino from public.servicios sv
         where sv.id = (p_args ->> 'registro_id')::bigint;
      end if;
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion, '?');
  end case;
  if p_args ? 'trabajo_id' and (p_args ->> 'trabajo_id')::bigint is distinct from v_destino then
    raise exception 'Argumentos incompatibles: el trabajo indicado no es el del registro';
  end if;
  return v_destino;
end;
$fn_resolver$;

create or replace function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_terminar' then return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen));
    when 'trabajo_equipo_situacion' then perform public.fn_trabajo_equipo_situacion(p_clave,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',a->>'nota',p_autor,p_origen); return null;
    when 'trabajo_registrar_resultado' then return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(a->>'completo')::boolean,(a->>'periodicidad_confirmada')::smallint,a->>'notas',p_autor,p_origen));
    when 'trabajo_entregar' then return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'rectificar' then return to_jsonb(public.fn_rectificar(p_clave,a->>'tabla',(a->>'registro_id')::bigint,a->>'motivo',coalesce(a->>'situacion','EN_TALLER'),p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$$;
