-- SEG · seguimiento de #434 (P2-1 del dictamen R-012): fn_trabajo_abrir rechaza una lista de equipos de varias dimensiones
-- (p. ej. '{{1,2}}') con su propio mensaje, «La lista de equipos tiene que ser una lista simple, no una matriz», en lugar del
-- error genérico de Postgres. Lo demás no cambia. Misma firma; create or replace conserva SECURITY DEFINER, search_path y permisos.
-- Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso de administración.
-- Parte del cuerpo de 20261215140000 (que tampoco está aplicada en producción); no edita ninguna migración anterior.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215150000_trabajo_abrir_matriz.sql (repone el cuerpo de 20261215140000).
CREATE OR REPLACE FUNCTION public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_centro bigint;
  v_falta  bigint;
  v_id     bigint;
  v_donde  text;
  v_n      integer := coalesce(cardinality(p_equipos), 0);
  v_total  integer;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  select p.donde_se_hace, p.centro_id into v_donde, v_centro from public.planes p where p.id = p_plan_id;
  if not found then
    raise exception 'El plan % no existe', p_plan_id;
  end if;

  -- SEG: la lista de equipos tiene que ser de una sola dimensión (P2-1 del revisor sobre #434): '{{1,2}}' ya se rechazaba,
  -- pero con el error genérico de Postgres sobre arrays multidimensionales (solo por llamada RPC directa).
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;

  -- SEG: un hueco vacío (NULL) en la lista de equipos se rechaza con su propio mensaje (P2-1 del revisor sobre #425):
  -- con #421 se rechazaba; con #425 se colaba y creaba una fila sin equipo.
  if array_position(p_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- SEG: un equipo que no existe tiene su propio mensaje (seguimiento de #421).
  select x.equipo_id into v_falta from unnest(p_equipos) as x(equipo_id)
   where x.equipo_id is not null and not exists (select 1 from public.equipos q where q.id = x.equipo_id)
   limit 1;
  if v_falta is not null then
    raise exception 'El equipo % no existe', v_falta;
  end if;

  -- SEG: cada equipo identificado tiene que ser del centro del plan o estar en el plan (sin baja). Todos los roles.
  if exists (
       select 1 from unnest(p_equipos) as x(equipo_id)
         join public.equipos q on q.id = x.equipo_id
        where (q.centro_id is distinct from v_centro
               and not exists (select 1 from public.plan_equipos pe
                                where pe.plan_id = p_plan_id and pe.equipo_id = x.equipo_id and pe.baja_en is null))) then
    raise exception 'Hay equipos que no son del centro del plan %', p_plan_id;
  end if;
  if p_nivel_detalle in ('CANTIDAD', 'MIXTO') and p_cantidad is null then
    raise exception 'El nivel % necesita la cantidad prevista', p_nivel_detalle;
  end if;
  if p_cantidad is not null and v_n > p_cantidad then
    raise exception 'Hay % equipos identificados y la cantidad prevista es %', v_n, p_cantidad;
  end if;

  -- Alcance: la cantidad prevista; si solo hay identificados, su número; sin cantidad, null.
  v_total := coalesce(p_cantidad, nullif(v_n, 0));

  insert into public.trabajos (plan_id, tipo, donde_se_hace)
  values (p_plan_id, p_tipo, v_donde)
  returning id into v_id;

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, descripcion, autor)
  values (v_id, 'INICIAL', p_nivel_detalle, v_total, p_descripcion, p_autor);

  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  select v_id, e, 1, p_autor from unnest(p_equipos) as e;

  if p_cantidad is not null and p_cantidad > v_n then
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (v_id, null, p_cantidad - v_n, p_autor);
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_abrir', 'trabajos', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'tipo', p_tipo, 'nivel_detalle', p_nivel_detalle,
                       'cantidad', v_total, 'identificados', v_n),
    p_origen, p_autor);
  return v_id;
end $function$;
