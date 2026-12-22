-- Vuelta atrás de 20261222130000_entrega_medio.sql (entrega por mensajería · medio de la entrega).
--
-- Repone tal cual las definiciones anteriores de fn_trabajo_entregar (6 parámetros, la de 20261221110000, sección 7),
-- fn_movil_ejecutar (la de 20261216120000 más la rama 'recepcion_directa' del PR #585, que la 130000 también lleva) y
-- fn_justificante_registrar (la de 20261213050000); quita la entrega con medio
-- (9 parámetros), fn_capacidad_entrega_medio y la columna justificantes.medio_entrega.
--
-- SE NIEGA si ya hay alguna entrega con medio (en su evento o en un justificante) o algún transporte creado por una entrega
-- por mensajería: eso son datos registrados, y en este proyecto los datos no se borran sin decisión expresa. Los eventos ya
-- registrados se quedan (son historia). Sin UPDATE ni DELETE (pg_safeupdate).

do $$
begin
  if exists (select 1 from public.justificantes where medio_entrega is not null)
     or exists (select 1 from public.eventos where tipo = 'trabajo_entregar' and datos ? 'medio')
     or exists (select 1 from public.transportes tr
                where tr.clave_envio is not null and tr.clave_operacion = md5(tr.clave_envio::text || ':transporte')::uuid) then
    raise exception 'Ya hay entregas registradas con medio (o envíos por mensajería): la vuelta atrás perdería ese dato. Decide antes qué hacer con ellas.';
  end if;
end $$;

-- fn_trabajo_entregar de 6 parámetros: la definición anterior, completa (deja de llamar a la de 9).
create or replace function public.fn_trabajo_entregar(p_clave uuid, p_trabajo_id bigint, p_fecha date, p_filas bigint[] DEFAULT NULL::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_n      integer;
  v_filas  bigint[];
  v_malas  bigint[];
  v_quien  record;
  v_hoy    date;
  v_ids    bigint[];
  v_centro boolean;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::integer;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);   -- bloquea el trabajo
  select t.donde_se_hace = 'CENTRO' into v_centro from public.trabajos t where t.id = p_trabajo_id;
  v_centro := coalesce(v_centro, false);

  -- Fecha de entrega (#247): no futura; hasta 30 días atrás salvo administración, sin límite. «Hoy» es el día
  -- en España según el SERVIDOR (no la hora del móvil, que la pone el dispositivo y no sirve para un límite).
  -- `komto.hoy_pruebas` solo lo fijan las pruebas pgTAP (fechas fijas); la API no puede fijar ajustes.
  select * into v_quien from public.fn_autor_rol(p_autor);
  v_hoy := coalesce(nullif(current_setting('komto.hoy_pruebas', true), '')::date, (now() at time zone 'Europe/Madrid')::date);
  if p_fecha is null then
    raise exception 'Falta la fecha de entrega';
  end if;
  if p_fecha > v_hoy then
    raise exception 'La fecha de entrega no puede ser posterior a hoy';
  end if;
  if v_quien.rol is distinct from 'administracion' and p_fecha < v_hoy - 30 then
    raise exception 'Solo administración puede registrar una entrega de hace más de 30 días';
  end if;

  if p_filas is not null then
    select array_agg(distinct f order by f) into v_filas from unnest(p_filas) f where f is not null;
    if v_filas is null then
      raise exception 'No hay equipos terminados que entregar';
    end if;
    perform 1 from public.trabajo_equipos te where te.id = any (v_filas) for update;
    select array_agg(f order by f) into v_malas
    from unnest(v_filas) f
    where not exists (select 1 from public.trabajo_equipos te
                      where te.id = f and te.trabajo_id = p_trabajo_id
                        and not te.anulado and te.situacion = 'TERMINADO');
    if v_malas is not null then
      raise exception 'Algún equipo ya no se puede entregar (ha cambiado desde que se anotó): %',
        array_to_string(v_malas, ', ');
      -- Código por defecto (P0001 → HTTP 400): la cola del móvil lo trata como RECHAZO visible.
      -- No se usa 40001, que la API traduce a 409 y la cola tomaría por «ya registrado».
    end if;
    -- Trabajo del centro: lo terminado que no está bajo custodia del taller se mantuvo en el cliente y no se entrega.
    if v_centro then
      select array_agg(te.id order by te.id) into v_malas
      from public.trabajo_equipos te
      where te.id = any (v_filas) and te.recibido_en is null;
      if v_malas is not null then
        raise exception 'Algún equipo se ha mantenido en el centro y no está en el taller: no se entrega (%)',
          array_to_string(v_malas, ', ');
      end if;
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
             where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
               and (not v_centro or te.recibido_en is not null)
               and (v_filas is null or te.id = any (v_filas)) and te.terminado_en > p_fecha) then
    raise exception 'No se puede entregar antes de terminar';
  end if;

  with u as (
    update public.trabajo_equipos te
       set situacion = 'ENTREGADO', entregado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
       and (not v_centro or te.recibido_en is not null)
       and (v_filas is null or te.id = any (v_filas))
    returning te.id)
  select count(*)::integer, array_agg(u.id order by u.id) into v_n, v_ids from u;
  if v_n = 0 then
    raise exception 'No hay equipos terminados que entregar';
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_entregar', 'trabajos', v_n::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'fecha', p_fecha, 'filas', v_n, 'ids', to_jsonb(v_ids)), p_origen, p_autor);
  return v_n;
end $function$;

-- fn_movil_ejecutar: la entrega sin medio (la definición de 20261216120000, con la rama 'recepcion_directa' de #585).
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
    -- Rama de la recepción directa del PR #585 (20261222020000): se conserva, como en la 130000, para no quitarla si aquella
    -- ya está aplicada. Sin fn_recepcion_directa en la base no se usa.
    when 'recepcion_directa' then return to_jsonb(public.fn_recepcion_directa(p_clave,(a->>'centro_id')::bigint,nullif(a->>'trabajo_id','')::bigint,
      coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),(a->>'cantidad')::integer,a->>'medio',a->>'notas',p_autor,p_origen));
    when 'trabajo_recibir' then return to_jsonb(public.fn_trabajo_recibir(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'cantidad')::integer,a->>'origen_entrada',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    when 'salida_reordenar' then return to_jsonb(public.fn_salida_reordenar(p_clave,(a->>'salida_id')::bigint,
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'antes') with ordinality t(x, o)),
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'nuevo') with ordinality t(x, o)),p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$function$;

-- fn_justificante_registrar: la definición anterior (sin medio_entrega).
create or replace function public.fn_justificante_registrar(p_clave uuid, p_operacion uuid, p_filas bigint[], p_cantidad integer, p_ruta text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'MOVIL'::text, p_vistos jsonb DEFAULT NULL::jsonb, p_texto text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien   record;
  v_j       public.justificantes;
  v_ev      public.eventos;
  v_trabajo bigint;
  v_tipo    text;
  v_fecha   date;
  v_filas   bigint[];
  v_equipos jsonb;
  v_motivo  text := nullif(trim(coalesce(p_motivo, '')), '');
  v_vistos  jsonb;
  v_acredita text[];
  v_detalle text := 'OPERACION';
  v_clausula constant text := 'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.';
begin
  if p_texto is not null and length(btrim(p_texto)) > 2000 then
    raise exception 'El texto del justificante es demasiado largo';
  end if;
  -- Lo que vio el cliente: lista de {texto, cantidad} (máx. 500 líneas, texto de 1 a 200 caracteres, cantidad > 0).
  if p_vistos is not null and jsonb_typeof(p_vistos) <> 'array' then
    raise exception 'La lista de equipos que vio el cliente no es válida';
  end if;
  if jsonb_array_length(coalesce(p_vistos, '[]')) > 500 or exists (
       select 1 from jsonb_array_elements(coalesce(p_vistos, '[]')) x
        where jsonb_typeof(x) <> 'object' or length(btrim(coalesce(x ->> 'texto', ''))) not between 1 and 200
           or coalesce(x ->> 'cantidad', '') !~ '^[0-9]{1,4}$' or (x ->> 'cantidad')::integer <= 0
           or (x ? 'equipo_id' and jsonb_typeof(x -> 'equipo_id') <> 'null' and coalesce(x ->> 'equipo_id', '') !~ '^[1-9][0-9]{0,17}$')) then
    raise exception 'La lista de equipos que vio el cliente no es válida';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('texto', btrim(x ->> 'texto'), 'cantidad', (x ->> 'cantidad')::integer)
                            || case when x ->> 'equipo_id' ~ '^[1-9][0-9]{0,17}$'
                                    then jsonb_build_object('equipo_id', (x ->> 'equipo_id')::bigint) else '{}'::jsonb end
                            order by o), '[]')
    into v_vistos from jsonb_array_elements(coalesce(p_vistos, '[]')) with ordinality as t(x, o);

  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null then
    raise exception 'Hace falta una sesión para registrar el justificante';
  end if;

  -- Un registro de cada vez por operación: el reintento simultáneo espera y encuentra el ya hecho.
  perform pg_advisory_xact_lock(320, hashtext(coalesce(p_operacion::text, '')));
  select coalesce(array_agg(distinct f order by f), '{}') into v_filas from unnest(coalesce(p_filas, '{}')) f where f is not null;

  -- Reintento: misma clave → mismo justificante (y solo el de quien lo registró), con las mismas unidades.
  select * into v_j from public.justificantes j where j.clave_operacion = p_clave;
  if found then
    if v_j.operacion_clave is distinct from p_operacion or v_j.ruta_storage is distinct from p_ruta
       or v_j.cantidad_firmada is distinct from p_cantidad
       or (cardinality(v_filas) > 0 and v_filas is distinct from
             (select coalesce(array_agg((x ->> 'id')::bigint order by (x ->> 'id')::bigint), '{}')
                from jsonb_array_elements(v_j.equipos) x))
       or v_j.motivo_sin_firma is distinct from v_motivo or v_j.creado_por is distinct from v_quien.autor
       or v_j.equipos_vistos is distinct from v_vistos
       or v_j.texto_aceptado is distinct from nullif(btrim(p_texto), '') then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_j.id;
  end if;

  if (p_ruta is null) = (v_motivo is null) then
    raise exception 'El justificante lleva la firma del cliente o el motivo de «Sin firma» (uno de los dos)';
  end if;
  if v_motivo is not null and length(v_motivo) < 3 then
    raise exception 'Escribe el motivo de «Sin firma»';
  end if;
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'El justificante tiene que incluir algún equipo';
  end if;

  select * into v_ev from public.eventos e where e.clave_operacion = p_operacion;
  if not found then
    raise exception 'La recogida o entrega todavía no está registrada: vuelve a intentarlo';
  end if;
  if v_ev.tipo not in ('trabajo_recoger', 'trabajo_entregar') then
    raise exception 'El justificante solo es de una recogida o de una entrega';
  end if;
  v_tipo := case v_ev.tipo when 'trabajo_recoger' then 'RECOGIDA' else 'ENTREGA' end;
  -- La recogida guarda el trabajo en registro_id; la entrega, en datos.trabajo_id (su registro_id es el nº de filas).
  v_trabajo := case when v_ev.tipo = 'trabajo_recoger' and v_ev.registro_id ~ '^[0-9]{1,18}$' then v_ev.registro_id::bigint
                    when v_ev.datos ->> 'trabajo_id' ~ '^[0-9]{1,18}$' then (v_ev.datos ->> 'trabajo_id')::bigint end;
  if v_trabajo is null then
    raise exception 'No se sabe de qué trabajo es esa recogida o entrega';
  end if;
  v_fecha := coalesce((v_ev.datos ->> 'fecha')::date, (v_ev.ocurrido_en at time zone 'Europe/Madrid')::date);

  -- Oficina y administración: cualquiera. Técnico: solo sus trabajos (los suyos o sin técnico, como fn_trabajo_es_mio).
  if not (v_quien.rol in ('oficina', 'administracion')
          or (v_quien.rol = 'tecnico' and exists (select 1 from public.trabajos t where t.id = v_trabajo
                                                  and (t.tecnico_id = v_quien.autor or t.tecnico_id is null)))) then
    raise exception 'No puedes registrar el justificante de este trabajo';
  end if;
  if exists (select 1 from public.justificantes j where j.operacion_clave = p_operacion) then
    raise exception 'Esta recogida o entrega ya tiene su justificante';
  end if;

  if exists (select 1 from unnest(v_filas) f
             where not exists (select 1 from public.trabajo_equipos te where te.id = f and te.trabajo_id = v_trabajo)) then
    raise exception 'Algún equipo del justificante no es de este trabajo';
  end if;
  if v_tipo = 'ENTREGA' then
    -- Las filas de ESTA entrega: todas entregadas en su fecha y tantas como registró la operación.
    -- Con 'ids' en el evento (entregas desde esta migración), exactamente esas; sin él (entregas anteriores), las
    -- comprobaciones de siempre: entregadas en su fecha y tantas como registró la operación.
    if cardinality(v_filas) = 0
       or (v_ev.datos ? 'ids' and v_filas is distinct from
             (select coalesce(array_agg(x::bigint order by x::bigint), '{}') from jsonb_array_elements_text(v_ev.datos -> 'ids') x))
       or cardinality(v_filas) <> coalesce((v_ev.datos ->> 'filas')::integer, -1)
       or exists (select 1 from public.trabajo_equipos te where te.id = any (v_filas)
                  and (te.anulado or te.situacion <> 'ENTREGADO' or te.entregado_en is distinct from v_fecha)) then
      raise exception 'Los equipos del justificante no coinciden con los de esa entrega';
    end if;
  elsif cardinality(v_filas) = 0 and jsonb_typeof(v_ev.datos -> 'equipos') = 'array' then
    -- Recogida sin filas del móvil: las que movió ESA recogida (su evento), no las de otra recogida del trabajo.
    select coalesce(array_agg(distinct te.id order by te.id), '{}') into v_filas
      from jsonb_array_elements(v_ev.datos -> 'equipos') x
      join public.trabajo_equipos te on te.id = (x ->> 'fila')::bigint and te.trabajo_id = v_trabajo;
  elsif cardinality(v_filas) = 0 then
    -- Recogida sin filas del móvil y sin detalle en su evento (recogidas antiguas): no se sabe qué movió. No se
    -- atribuyen los equipos del plan o del trabajo: lista vacía y SIN_DETALLE (antes se tomaban todas las filas).
    -- Con filas del móvil se guardan EXACTAMENTE esas (las que se enseñaron al firmar), aunque la ficha haya cambiado
    -- antes de sincronizar (P1 de revisión sobre 5bfaf38); ya se ha comprobado que son de este trabajo.
    v_detalle := 'SIN_DETALLE';
  end if;

  -- La unidad real de cada línea (equipo, modelo y serie). En una entrega, además, si es el MISMO equipo que se recogió
  -- en esa fila (según el evento de su recogida) o un EQUIVALENTE revisado (otro equipo, o la fila tiene un equipo
  -- retirado por intercambio o sustitución, #177); sin unidad identificada o sin constancia de lo recogido: SIN_CONSTANCIA.
  select coalesce(jsonb_agg(jsonb_build_object('id', te.id, 'equipo_id', te.equipo_id, 'modelo', e.modelo,
                                                'numero_serie', e.numero_serie, 'cantidad', te.cantidad)
                            || case when v_tipo = 'ENTREGA' then jsonb_build_object(
                                 'entrega', case when te.equipo_id is null then 'SIN_CONSTANCIA'
                                                 when r.recogido is not null and r.recogido = te.equipo_id then 'MISMO'
                                                 when r.recogido is not null or te.retirado_equipo_id is not null then 'EQUIVALENTE'
                                                 else 'SIN_CONSTANCIA' end,
                                 'recogido_equipo_id', case when te.equipo_id is not null
                                                             and coalesce(r.recogido, te.retirado_equipo_id) is distinct from te.equipo_id
                                                            then coalesce(r.recogido, te.retirado_equipo_id) end)
                                    else '{}'::jsonb end
                            order by te.id), '[]')
    into v_equipos
    from public.trabajo_equipos te
    left join public.equipos e on e.id = te.equipo_id
    left join lateral (
      select (x ->> 'equipo_id')::bigint as recogido
        from public.eventos ev, jsonb_array_elements(case when jsonb_typeof(ev.datos -> 'equipos') = 'array'
                                                          then ev.datos -> 'equipos' else '[]'::jsonb end) x
       where ev.tipo = 'trabajo_recoger' and ev.tabla = 'trabajos' and ev.registro_id = te.trabajo_id::text
         and x ->> 'fila' ~ '^[0-9]{1,18}$' and (x ->> 'fila')::bigint = te.id
         and x ->> 'equipo_id' ~ '^[0-9]{1,18}$'
       order by ev.id desc limit 1) r on true
   where te.id = any (v_filas);
  v_acredita := case when p_ruta is null then '{}'::text[]          -- sin firma: constancia y motivo, nada acreditado
                     when v_tipo = 'ENTREGA' then array['DEVOLUCION']
                     -- P1 de R13 sobre 38136e1: ENCARGO solo con la cláusula de renovación aceptada, idéntica a la que
                     -- enseña el móvil (TEXTO_RECOGIDA_MANTENIMIENTO). El texto general o cualquier otro: solo TRASLADO.
                     when btrim(coalesce(p_texto, '')) = v_clausula
                          and exists (select 1 from public.trabajos t where t.id = v_trabajo and t.tipo = 'MANTENIMIENTO')
                       then array['TRASLADO', 'ENCARGO']
                     else array['TRASLADO'] end;

  if p_ruta is not null then
    if p_ruta <> (v_trabajo::text || '/' || p_clave::text || '.png') then
      raise exception 'La ruta de la firma no corresponde a su trabajo y su clave';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'firmas' and o.name = p_ruta) then
      raise exception 'La firma todavía no está subida: vuelve a intentarlo';
    end if;
  end if;

  insert into public.justificantes (clave_operacion, operacion_clave, tipo, trabajo_id, fecha, firmado, ruta_storage,
                                    motivo_sin_firma, cantidad_firmada, equipos, equipos_vistos, equipos_movidos, texto_aceptado, acredita, detalle_equipos, creado_por)
  values (p_clave, p_operacion, v_tipo, v_trabajo, v_fecha, p_ruta is not null, p_ruta, v_motivo, p_cantidad,
          v_equipos, v_vistos, case when v_tipo = 'RECOGIDA' then v_ev.datos -> 'equipos' end, nullif(btrim(p_texto), ''), v_acredita, v_detalle, v_quien.autor)
  returning * into v_j;

  perform public.fn_evento_registrar(
    p_clave, 'justificante_registrar', 'justificantes', v_j.id::text,
    jsonb_build_object('trabajo_id', v_trabajo, 'tipo', v_tipo, 'operacion', p_operacion, 'firmado', v_j.firmado),
    p_origen, v_quien.autor);
  return v_j.id;
end $function$;

drop function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text, text, text, text);
drop function public.fn_capacidad_entrega_medio();
alter table public.justificantes drop constraint justificantes_medio_entrega_check;
alter table public.justificantes drop column medio_entrega;
