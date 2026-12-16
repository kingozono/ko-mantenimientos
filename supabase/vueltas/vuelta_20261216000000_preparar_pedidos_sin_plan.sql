-- Vuelta atrás de 20261216000000_preparar_pedidos_sin_plan.sql (BD-14). No se ejecuta sola: no está en migrations/.
-- No toca datos: repone fn_pedidos_preparar a su definición anterior (solo plan_id). Los ficheros ya generados con trabajos sin plan se quedan.
CREATE OR REPLACE FUNCTION public.fn_pedidos_preparar(p_clave uuid, p_pedidos jsonb, p_fecha date, p_autor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(fichero_id bigint, nombre_fichero text, contenido bytea)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien    record;
  v_p        jsonb;
  v_plan     text;
  v_trabajo  bigint;
  v_ids      bigint[] := '{}';
  v_cant     integer;
  v_huella   text;
  v_ev       public.eventos;
  v_lote     uuid;
begin
  if p_clave is null then
    raise exception 'Falta la clave de la operación';
  end if;
  v_lote := md5(p_clave::text || '|lote')::uuid;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración preparan pedidos';
  end if;
  if jsonb_typeof(p_pedidos) is distinct from 'array' or jsonb_array_length(p_pedidos) = 0 then
    raise exception 'No hay pedidos que preparar';
  end if;
  if (select count(distinct x ->> 'plan_id') from jsonb_array_elements(p_pedidos) x) <> jsonb_array_length(p_pedidos) then
    raise exception 'Hay planes repetidos';
  end if;

  -- Serializa: primero por clave del lote (un reintento simultáneo espera y recibe el mismo
  -- fichero) y después por plan, en orden (dos lotes distintos con el mismo plan no chocan en el
  -- índice de trabajos abiertos: el segundo ve el trabajo y recibe el mensaje claro). Revisión de #124.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_preparar|' || v_lote::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_plan|' || t.plan, 0))
  from (select distinct e ->> 'plan_id' as plan from jsonb_array_elements(p_pedidos) e order by 1) t;

  -- Reintento del lote: solo si es idéntico (autor, operación y huella de toda la petición).
  -- La clave del lote se registra al final, en la misma transacción que el fichero; si p_clave ya
  -- existe sin ella, se usó para otra operación. Nada se abre antes de esta comprobación.
  v_huella := md5(jsonb_build_array('pedidos_preparar', p_pedidos, p_fecha)::text);
  select * into v_ev from public.eventos e where e.clave_operacion = v_lote;
  if found then
    if v_ev.autor is distinct from v_quien.autor or v_ev.tipo is distinct from 'pedidos_preparar'
       or v_ev.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    select array_agg(x::bigint order by o) into v_ids
    from jsonb_array_elements_text(v_ev.datos -> 'trabajo_ids') with ordinality as t(x, o);
    return query select * from public.fn_pedidos_generar(p_clave, v_ids, p_fecha, '', 0, v_quien.autor);
    return;
  end if;
  if exists (select 1 from public.eventos e where e.clave_operacion = p_clave) then
    raise exception 'La clave % ya se usó con otros datos', p_clave;
  end if;

  -- Primero se comprueba todo; así un pedido mal no deja trabajos abiertos a medias ni errores técnicos.
  for v_p in select x from jsonb_array_elements(p_pedidos) x loop
    v_plan := v_p ->> 'plan_id';
    perform public.fn_plan_exigir_activo(v_plan);
    -- #306: técnico elegido para el trabajo de este pedido (opcional): tiene que ser un técnico activo.
    perform public.fn_tecnico_activo_o_nulo(nullif(v_p ->> 'tecnico_id', '')::uuid);
    if jsonb_typeof(v_p -> 'lineas') is distinct from 'array' or jsonb_array_length(v_p -> 'lineas') = 0 then
      raise exception 'El pedido del plan % necesita al menos una línea', coalesce(v_plan, '?');
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_p -> 'lineas') as x(referencia text, cantidad_centesimas integer, pvp_centimos integer)
      where nullif(btrim(x.referencia), '') is null or x.cantidad_centesimas is null or x.cantidad_centesimas <= 0
         or x.pvp_centimos is null or x.pvp_centimos < 0
    ) then
      raise exception 'Cada línea necesita referencia, cantidad mayor que 0 y precio (0 o más)';
    end if;
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = md5(p_clave::text || '|trabajo|' || coalesce(v_plan, ''))::uuid)
       and exists (select 1 from public.trabajos w
                   where w.plan_id = v_plan and w.tipo = 'MANTENIMIENTO' and w.estado = 'ABIERTO') then
      raise exception 'El plan % ya tiene un trabajo de mantenimiento abierto: prepara su pedido desde ese trabajo', v_plan;
    end if;
  end loop;

  for v_p in select x from jsonb_array_elements(p_pedidos) x loop
    v_plan := v_p ->> 'plan_id';
    -- Alcance: la suma de unidades de las líneas, si son enteras; si no, sin cantidad.
    select case when bool_and(l.cantidad_centesimas % 100 = 0) then sum(l.cantidad_centesimas) / 100 end
      into v_cant
    from jsonb_to_recordset(coalesce(v_p -> 'lineas', '[]')) as l(cantidad_centesimas integer);
    v_trabajo := public.fn_trabajo_abrir(
      md5(p_clave::text || '|trabajo|' || coalesce(v_plan, ''))::uuid, v_plan, 'MANTENIMIENTO',
      case when v_cant is null then 'SIN_CANTIDAD' else 'CANTIDAD' end, v_cant::integer, null, '{}',
      v_quien.autor, 'OFICINA');
    perform public.fn_trabajo_poner_elegido(v_trabajo, nullif(v_p ->> 'tecnico_id', '')::uuid);
    perform public.fn_pedido_lineas_guardar(
      md5(p_clave::text || '|lineas|' || coalesce(v_plan, ''))::uuid, v_trabajo, v_p -> 'lineas',
      v_p ->> 'su_pedido', v_quien.autor, 'OFICINA');
    v_ids := v_ids || v_trabajo;
  end loop;

  return query select * from public.fn_pedidos_generar(p_clave, v_ids, p_fecha, '', 0, v_quien.autor);
  perform public.fn_evento_registrar(
    v_lote, 'pedidos_preparar', 'pedidos_ficheros', array_to_string(v_ids, ','),
    jsonb_build_object('peticion', v_huella, 'trabajo_ids', to_jsonb(v_ids), 'fecha', p_fecha),
    'OFICINA', v_quien.autor);
end;
$function$;
