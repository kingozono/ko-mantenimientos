-- SAT-KO · Encargo 2A «custodia completa», parte 2: recepción directa en el taller (decisión 6 de administración, 21/12/2026).
--
-- Decisión: la recepción directa (el cliente trae el equipo, o llega por su mensajería, sin recogida nuestra) es UNA sola
-- operación, también por la cola del móvil: abrir el trabajo si no lo hay + recibir. SIN justificante al cliente: queda
-- solo el evento con la fecha, quién, el medio y los equipos.
--
-- Por qué una sola operación (caso D4 del informe del encargo 1): encadenar «abrir» y «recibir» por la cola no funciona sin
-- conexión, porque la recepción necesita el id de la fila, que solo existe después de abrir en el servidor.
--
-- Qué añade:
--   · fn_recepcion_directa(p_clave, p_centro_id, p_trabajo_id, p_equipos, p_cantidad, p_medio, p_notas, p_autor, p_origen):
--       - sin trabajo: abre una REPARACIÓN del centro (fn_trabajo_abrir, clave derivada) con los equipos indicados y/o una
--         cantidad sin identificar, y los recibe todos;
--       - con trabajo (abierto, del centro): recibe los equipos indicados (tienen que estar en el trabajo, en el cliente o
--         recogidos) y/o esa cantidad de las unidades sin identificar;
--       - medio: CLIENTE_EN_PERSONA o MENSAJERIA_CLIENTE; cada recepción es fn_trabajo_recibir (marca recibido_en, como
--         siempre), con una clave derivada; ningún justificante;
--       - evento «recepcion_directa» con el trabajo, si es nuevo, el medio, las notas, los equipos, la cantidad y las filas;
--       - la guarda de custodia de la parte 1 (20261222010000) rechaza un equipo que ya está en el taller por otro trabajo;
--       - idempotente: el reintento con la misma clave devuelve el mismo trabajo (sin abrir otro); con otros datos, error.
--     Equipo desconocido: se recibe como cantidad y se identifica después (fn_trabajo_identificar, como hoy).
--   · fn_movil_trabajo y fn_movil_ejecutar: operación de la cola «recepcion_directa». Con trabajo, la detección de conflicto
--     (cerrado o rectificado mientras tanto) es la de siempre; sin trabajo, como trabajo_abrir. Es una operación nueva: lo
--     que ya está en la cola no cambia.
--
-- Depende de 20261222010000_custodia_traslado.sql. Integrar NO aplica nada.
-- Vuelta atrás: supabase/vueltas/vuelta_20261222020000_recepcion_directa.sql.

create or replace function public.fn_recepcion_directa(
  p_clave uuid, p_centro_id bigint, p_trabajo_id bigint default null, p_equipos bigint[] default '{}',
  p_cantidad integer default null, p_medio text default null, p_notas text default null,
  p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_equipos bigint[] := '{}';
  v_notas   text := nullif(btrim(coalesce(p_notas, '')), '');
  v_huella  text;
  v_t       public.trabajos;
  v_nuevo   boolean := p_trabajo_id is null;
  v_id      bigint;
  v_n       integer;
  v_fila    record;
  v_filas   jsonb := '[]';
  v_falta   integer;
  v_toma    integer;
  v_r       bigint;
  v_e       bigint;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;
  if array_position(p_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;
  select coalesce(array_agg(distinct e order by e), '{}') into v_equipos from unnest(coalesce(p_equipos, '{}')) e;
  v_huella := md5(jsonb_build_array('recepcion_directa', p_centro_id, p_trabajo_id, to_jsonb(v_equipos), p_cantidad, p_medio, v_notas)::text);

  -- Cerrojo por clave y «usuario sin perfil activo». Un reintento devuelve el mismo trabajo; con otros datos, error.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    if (select e.datos ->> 'peticion' from public.eventos e where e.clave_operacion = p_clave) is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_prev::bigint;
  end if;

  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('tecnico', 'oficina', 'administracion') then
    raise exception 'Tu perfil no recibe equipos en el taller';
  end if;
  if p_medio is null or p_medio not in ('CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE') then
    raise exception 'En una recepción directa el equipo lo trae el cliente o llega por su mensajería';
  end if;
  if p_cantidad is not null and p_cantidad < 1 then
    raise exception 'La cantidad tiene que ser mayor que cero';
  end if;
  if cardinality(v_equipos) = 0 and p_cantidad is null then
    raise exception 'Indica qué equipos llegan o cuántos';
  end if;

  if v_nuevo then
    if p_centro_id is null then
      raise exception 'Elige el cliente y el centro';
    end if;
    v_n := cardinality(v_equipos);
    v_id := public.fn_trabajo_abrir(md5(p_clave::text || '|trabajo')::uuid, null, 'REP',
              case when p_cantidad is null then 'IDENTIFICADOS' when v_n = 0 then 'CANTIDAD' else 'MIXTO' end,
              case when p_cantidad is null then null else v_n + p_cantidad end,
              'Recepción directa en el taller', v_equipos, v_quien.autor,
              case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, p_centro_id);
  else
    v_t := public.fn_trabajo_abierto(p_trabajo_id);   -- bloquea; abierto y, para el técnico, suyo o sin asignar
    if p_centro_id is not null
       and coalesce((select pl.centro_id from public.planes pl where pl.id = v_t.plan_id), v_t.centro_id) is distinct from p_centro_id then
      raise exception 'El trabajo T-% no es de ese centro', lpad(p_trabajo_id::text, 5, '0');
    end if;
    v_id := p_trabajo_id;
  end if;

  -- Equipos identificados: cada uno, su fila (en el cliente o recogida).
  foreach v_e in array v_equipos loop
    select te.id, te.situacion into v_fila from public.trabajo_equipos te
     where te.trabajo_id = v_id and te.equipo_id = v_e and not te.anulado;
    if not found then
      raise exception 'El equipo % no está en el trabajo T-%: añádelo antes', v_e, lpad(v_id::text, 5, '0');
    end if;
    if v_fila.situacion not in ('EN_CLIENTE', 'RECOGIDO') then
      raise exception 'El equipo % ya está en el taller o terminado en el trabajo T-%', v_e, lpad(v_id::text, 5, '0');
    end if;
    v_r := public.fn_trabajo_recibir(md5(p_clave::text || '|recibir|' || v_fila.id)::uuid, v_fila.id, null, p_medio, v_notas,
                                     v_quien.autor, case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end);
    v_filas := v_filas || jsonb_build_object('fila', v_r, 'equipo_id', v_e);
  end loop;

  -- Sin identificar: de los bloques del trabajo que siguen en el cliente o recogidos, por orden.
  if p_cantidad is not null then
    v_falta := p_cantidad;
    for v_fila in select te.id, te.cantidad from public.trabajo_equipos te
                   where te.trabajo_id = v_id and te.equipo_id is null and not te.anulado and te.situacion in ('EN_CLIENTE', 'RECOGIDO')
                   order by te.id loop
      exit when v_falta = 0;
      v_toma := least(v_falta, v_fila.cantidad);
      v_r := public.fn_trabajo_recibir(md5(p_clave::text || '|recibir|' || v_fila.id)::uuid, v_fila.id, v_toma, p_medio, v_notas,
                                       v_quien.autor, case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end);
      v_filas := v_filas || jsonb_build_object('fila', v_r, 'cantidad', v_toma);
      v_falta := v_falta - v_toma;
    end loop;
    if v_falta > 0 then
      raise exception 'En el trabajo T-% no quedan % equipos sin identificar por recibir', lpad(v_id::text, 5, '0'), p_cantidad;
    end if;
  end if;

  -- Sin justificante (decisión 6): solo el evento, con la fecha (la del evento), quién, el medio y los equipos.
  perform public.fn_evento_registrar(p_clave, 'recepcion_directa', 'trabajos', v_id::text,
    jsonb_build_object('trabajo_id', v_id, 'trabajo_nuevo', v_nuevo, 'centro_id', p_centro_id, 'medio', p_medio, 'notas', v_notas,
                       'equipos', to_jsonb(v_equipos), 'cantidad', p_cantidad, 'filas', v_filas, 'peticion', v_huella),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_id;
end $$;
revoke all on function public.fn_recepcion_directa(uuid, bigint, bigint, bigint[], integer, text, text, uuid, text) from public, anon;
grant execute on function public.fn_recepcion_directa(uuid, bigint, bigint, bigint[], integer, text, text, uuid, text) to authenticated;

-- Cola del móvil: la operación nueva (definiciones de main + lo marcado «2A»).
CREATE OR REPLACE FUNCTION public.fn_movil_trabajo(p_operacion text, p_args jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir', 'parada_posponer', 'salida_reordenar' then return null;
    -- 2A (decisión 6): con trabajo, se mira como cualquier operación de ese trabajo (cerrado o rectificado: conflicto);
    -- sin trabajo, abre uno nuevo (como trabajo_abrir).
    when 'recepcion_directa' then
      return nullif(p_args ->> 'trabajo_id', '')::bigint;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar', 'trabajo_terminar',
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
$function$;

CREATE OR REPLACE FUNCTION public.fn_movil_ejecutar(p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text)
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
    -- 2A (decisión 6): recepción directa en el taller, una sola operación (abrir si hace falta + recibir).
    when 'recepcion_directa' then return to_jsonb(public.fn_recepcion_directa(p_clave,(a->>'centro_id')::bigint,nullif(a->>'trabajo_id','')::bigint,
      coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),(a->>'cantidad')::integer,a->>'medio',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    when 'salida_reordenar' then return to_jsonb(public.fn_salida_reordenar(p_clave,(a->>'salida_id')::bigint,
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'antes') with ordinality t(x, o)),
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'nuevo') with ordinality t(x, o)),p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$function$;
