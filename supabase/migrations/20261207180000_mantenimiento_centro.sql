-- Mantenimiento en el centro desde la ruta (#245, decisión de administración 07/12/2026).
-- Si no se puede hacer, se registra el servicio «NO REALIZADO» (y además se pospone la parada, #235). Un «No
-- realizado» no renueva el vencimiento; con la fecha programada ya pasada, el plan sale «NO REALIZADO —
-- REPROGRAMAR» (P1), regla ya vigente en fn_vencimientos. Terminar equipos uno a uno o «Todo hecho» y el resultado completo/parcial usan las operaciones
-- que ya existen (trabajo_equipo_terminar, trabajo_registrar_resultado). Repositorio público: sin datos.

create function public.fn_trabajo_no_realizado(
  p_clave uuid, p_trabajo_id bigint, p_fecha date, p_notas text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_trabajo public.trabajos;
  v_hoy     date;
  v_id      bigint;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is not distinct from 'oficina' then
    raise exception 'Solo el técnico y administración registran que no se pudo hacer el servicio';
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  -- Solo el flujo «Mantenimiento en el centro»: ni reparaciones ni trabajos de taller (también por RPC directa).
  if v_trabajo.tipo is distinct from 'MANTENIMIENTO' or v_trabajo.donde_se_hace is distinct from 'CENTRO' then
    raise exception 'El trabajo % no es un mantenimiento en el centro: «No realizado» no se aplica', v_trabajo.id;
  end if;
  if v_quien.rol = 'tecnico' and v_trabajo.tecnico_id is not null and v_trabajo.tecnico_id <> v_quien.autor then
    raise exception 'El trabajo % no es tuyo', v_trabajo.id;
  end if;
  -- «Hoy» del servidor (como la fecha de entrega, #247); komto.hoy_pruebas solo lo fijan las pruebas.
  v_hoy := coalesce(nullif(current_setting('komto.hoy_pruebas', true), '')::date, (now() at time zone 'Europe/Madrid')::date);
  if p_fecha is null or p_fecha > v_hoy then
    raise exception 'La fecha del servicio no puede faltar ni ser posterior a hoy';
  end if;
  if exists (select 1 from public.servicios s where s.trabajo_id = v_trabajo.id and s.resultado = 'REALIZADO' and not s.anulado) then
    raise exception 'El trabajo % ya tiene su servicio realizado', v_trabajo.id;
  end if;

  insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, notas, creado_por)
  values (v_trabajo.plan_id, v_trabajo.id, v_trabajo.tipo, 'NO REALIZADO', p_fecha, nullif(btrim(coalesce(p_notas, '')), ''), v_quien.autor)
  returning id into v_id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_no_realizado', 'servicios', v_id::text,
    jsonb_build_object('trabajo_id', v_trabajo.id, 'plan_id', v_trabajo.plan_id, 'fecha', p_fecha, 'notas', p_notas),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_id;
end $$;

revoke all on function public.fn_trabajo_no_realizado(uuid, bigint, date, text, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_no_realizado(uuid, bigint, date, text, uuid, text) to authenticated;

-- Permite que la app active el botón solo después de aplicar esta migración.
-- La variante de Ruta exige también la operación de aplazar de #235.
create function public.fn_mantenimiento_centro_disponible(p_desde_ruta boolean)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case when p_desde_ruta is false then true
    when p_desde_ruta is true then pg_catalog.to_regprocedure('public.fn_parada_posponer(uuid,bigint,text,text,uuid,text)') is not null
    else false end;
$$;
revoke all on function public.fn_mantenimiento_centro_disponible(boolean) from public, anon;
grant execute on function public.fn_mantenimiento_centro_disponible(boolean) to authenticated;

-- Cola del móvil: operación «trabajo_no_realizado» sobre su trabajo (con detección de conflictos de trabajo).
-- Estas dos funciones se reescriben enteras e incluyen también «parada_posponer» (#235, 20261207150000) y
-- «trabajo_recibir» (#238, 20261207160000): esta migración va DESPUÉS de esas dos.
create or replace function public.fn_movil_trabajo(p_operacion text, p_args jsonb)
returns bigint language plpgsql stable security invoker set search_path = '' as $fn_resolver$
declare v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir', 'parada_posponer' then return null;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar',
         'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir', 'trabajo_no_realizado' then
      return (p_args ->> 'trabajo_id')::bigint;
    when 'trabajo_equipo_terminar', 'trabajo_equipo_situacion', 'trabajo_recibir' then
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
    when 'parada_posponer' then return to_jsonb(public.fn_parada_posponer(p_clave,(a->>'parada_id')::bigint,a->>'motivo',a->>'notas',p_autor,p_origen));
    when 'trabajo_recibir' then return to_jsonb(public.fn_trabajo_recibir(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'cantidad')::integer,a->>'origen_entrada',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$$;
