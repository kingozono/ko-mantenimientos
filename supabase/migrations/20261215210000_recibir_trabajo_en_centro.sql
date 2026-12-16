-- BD-14 · D-T2 = C (decisión del administrador, 15/12/2026 23:12): se puede recibir en el taller un equipo de un trabajo «en el centro»
-- SIN cambiar el trabajo. Sustituye a D-T2 = B de la 170000 (que mandaba abrir una reparación en taller).
--   · fn_trabajo_recibir: se quita el bloqueo «El trabajo % se hace en el centro: sus equipos no se reciben en el taller». Misma firma y mismo cuerpo.
--   · fn_transporte_prever: se quita el rechazo de una ENTRADA de equipos en un trabajo del centro. Misma firma y mismo cuerpo.
-- El trabajo conserva su «dónde se hace» (CENTRO). La fila del equipo pasa a EN_TALLER como en cualquier recepción.
-- D-T3 = A (entregado al dárselo a la agencia), D-T4 (sin justificante) y D-T1 (cada envío lleva su propio medio: transportes.medio) ya los cumple la 170000.
-- «Lo trae el técnico» (TECNICO) ya está en la 180000. Depende de la 20261215200000 (ver el P1 más abajo).
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215210000_recibir_trabajo_en_centro.sql.

-- P1 de la revisión (16/12/2026): un equipo recibido en el taller desde un trabajo «en el centro» se perdía al cerrar el trabajo (la guarda solo miraba
-- donde_se_hace = 'TALLER'). Ahora el cierre y la ubicación miran la SITUACIÓN DEL EQUIPO:
--   · trabajo_equipos.recibido_en (nueva): marca la fila que ha entrado en el taller con fn_trabajo_recibir (también la fila partida de una recepción parcial).
--   · Una fila RECOGIDO o EN_TALLER nunca deja cerrar el trabajo, sea del taller o del centro (cubre también fn_trabajo_recoger sobre un trabajo del centro).
--   · Una fila recibida en el taller (recibido_en) y aún no ENTREGADA exige entrega aunque ya esté TERMINADO o PARCIAL, también en un trabajo del centro.
--   · Se aplica en v_trabajos_progreso (fn_trabajo_cerrar), en fn_trabajo_terminar y en fn_equipos_ubicacion (el equipo recibido sigue «fuera» hasta entregarse).
-- Esta migración necesita la 20261215200000 (fn_trabajo_terminar): se aplica DESPUÉS de ella.
alter table public.trabajo_equipos add column recibido_en timestamptz;

CREATE OR REPLACE FUNCTION public.fn_trabajo_recibir(p_clave uuid, p_trabajo_equipo_id bigint, p_cantidad integer, p_origen_entrada text, p_notas text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev    text;
  v_quien   record;
  v_te      public.trabajo_equipos;
  v_trabajo public.trabajos;
  v_id      bigint;
  v_n       integer;
  v_notas   text := nullif(btrim(coalesce(p_notas, '')), '');
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null then raise exception 'Usuario sin perfil activo'; end if;
  if p_origen_entrada is null or p_origen_entrada not in
     ('CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE', 'RECOGIDA_AGENCIA', 'TECNICO', 'OTRO') then
    raise exception 'Origen de la entrada no válido: %', coalesce(p_origen_entrada, '(vacío)');
  end if;
  if p_origen_entrada = 'OTRO' and v_notas is null then
    raise exception 'Con el origen «Otro» hay que escribir una nota';
  end if;

  -- Orden de bloqueo común: primero el trabajo (abierto y, para el técnico, suyo o sin asignar), después la fila.
  v_trabajo := public.fn_trabajo_abierto((select te.trabajo_id from public.trabajo_equipos te where te.id = p_trabajo_equipo_id));
  if v_quien.rol = 'tecnico' and v_trabajo.tecnico_id is not null and v_trabajo.tecnico_id <> v_quien.autor then
    raise exception 'El trabajo % no es tuyo', v_trabajo.id;
  end if;
  select * into v_te from public.trabajo_equipos te where te.id = p_trabajo_equipo_id for update;
  if not found or v_te.anulado then
    raise exception 'La fila % de equipos del trabajo no existe o está anulada', p_trabajo_equipo_id;
  end if;
  if v_te.situacion not in ('EN_CLIENTE', 'RECOGIDO') then
    raise exception 'Ya está en el taller o terminado (situación %)', v_te.situacion;
  end if;
  if p_cantidad is not null and (p_cantidad < 1 or p_cantidad > v_te.cantidad
     or (v_te.equipo_id is not null and p_cantidad <> 1)) then
    raise exception 'Cantidad % no válida para esta fila', p_cantidad;
  end if;
  v_n := coalesce(p_cantidad, v_te.cantidad);

  if v_n < v_te.cantidad then
    -- Llega solo una parte del bloque: el resto sigue donde estaba.
    update public.trabajo_equipos set cantidad = cantidad - v_n, actualizado_por = v_quien.autor, actualizado_en = now()
     where id = v_te.id;
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, actualizado_por, recibido_en)
    values (v_te.trabajo_id, null, v_n, 'EN_TALLER', v_quien.autor, now())
    returning id into v_id;
  else
    update public.trabajo_equipos set situacion = 'EN_TALLER', recibido_en = now(), actualizado_por = v_quien.autor, actualizado_en = now()
     where id = v_te.id;
    v_id := v_te.id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_recibir', 'trabajo_equipos', v_id::text,
    jsonb_build_object('trabajo_id', v_te.trabajo_id, 'fila_origen', v_te.id, 'cantidad', v_n,
                       'situacion_anterior', v_te.situacion, 'origen_entrada', p_origen_entrada, 'notas', v_notas),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.fn_transporte_prever(p_clave uuid, p_trabajo_id bigint, p_sentido text, p_medio text, p_agencia text DEFAULT NULL::text, p_seguimiento text DEFAULT NULL::text, p_bultos integer DEFAULT NULL::integer, p_fecha_prevista date DEFAULT NULL::date, p_notas text DEFAULT NULL::text, p_portes text DEFAULT NULL::text, p_contenido text DEFAULT 'EQUIPOS'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_autor uuid; v_prev text; v_id bigint; v_trabajo public.trabajos; v_args jsonb;
  v_contenido text := coalesce(p_contenido, 'EQUIPOS'); v_portes text := nullif(btrim(p_portes), '');
begin
  v_autor := public.fn_transporte_rol();
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_args := jsonb_build_object('trabajo_id', p_trabajo_id, 'sentido', p_sentido, 'medio', p_medio,
    'agencia', nullif(btrim(p_agencia), ''), 'seguimiento', nullif(btrim(p_seguimiento), ''), 'bultos', p_bultos,
    'fecha_prevista', p_fecha_prevista, 'notas', nullif(btrim(p_notas), ''), 'portes', v_portes, 'contenido', v_contenido);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    perform public.fn_transporte_misma_peticion(p_clave, v_args);
    return v_prev::bigint;
  end if;
  if v_contenido not in ('EQUIPOS', 'PIEZAS') then raise exception 'Contenido no válido: %', v_contenido; end if;
  if p_sentido is null or p_sentido not in ('ENTRADA', 'SALIDA') then
    raise exception 'Sentido no válido: % (ENTRADA o SALIDA)', coalesce(p_sentido, '(vacío)');
  end if;
  if p_medio is null or p_medio not in ('CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE', 'AGENCIA_NUESTRA', 'TECNICO', 'OTRO') then
    raise exception 'Medio de transporte no válido: %', coalesce(p_medio, '(vacío)');
  end if;
  if p_medio = 'OTRO' and v_args ->> 'notas' is null then
    raise exception 'Con el medio «Otro» hay que escribir una nota';
  end if;
  if p_bultos is not null and p_bultos < 1 then raise exception 'Los bultos tienen que ser 1 o más'; end if;
  if v_portes is not null and v_portes not in ('PAGADOS', 'DEBIDOS') then
    raise exception 'Los portes son PAGADOS o DEBIDOS (o se dejan sin indicar)';
  end if;
  if v_contenido = 'PIEZAS' and v_args ->> 'notas' is null then
    raise exception 'Un transporte de piezas necesita en las notas qué piezas son';
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  -- D-T2 = C (administrador, 15/12 23:12): un equipo de un trabajo que se hace en el centro se puede recibir en el taller SIN cambiar el trabajo.
  insert into public.transportes (clave_operacion, trabajo_id, sentido, medio, agencia, seguimiento, bultos,
    fecha_prevista, notas, portes, contenido, creado_por)
  values (p_clave, p_trabajo_id, p_sentido, p_medio, v_args->>'agencia', v_args->>'seguimiento', p_bultos,
    p_fecha_prevista, v_args->>'notas', v_portes, v_contenido, v_autor)
  returning id into v_id;
  -- registro_id = el id del transporte (texto).
  perform public.fn_evento_registrar(p_clave, 'transporte_prever', 'transportes', v_id::text,
    v_args || jsonb_build_object('transporte_id', v_id, 'args', v_args), 'OFICINA', v_autor);
  return v_id;
end $function$;

-- v_trabajos_progreso: motivo_no_cerrable por la situación del equipo (mismas columnas que antes).
CREATE OR REPLACE VIEW public.v_trabajos_progreso AS
WITH alcance AS (
         SELECT DISTINCT ON (a.trabajo_id) a.trabajo_id,
            a.nivel_detalle,
            a.cantidad
           FROM trabajo_alcance a
          ORDER BY a.trabajo_id, a.id DESC
        ), equipos AS (
         SELECT te.trabajo_id,
            sum(te.cantidad) FILTER (WHERE (te.situacion = ANY (ARRAY['TERMINADO'::text, 'ENTREGADO'::text]))) AS terminados,
            sum(te.cantidad) FILTER (WHERE (te.situacion = 'ENTREGADO'::text)) AS entregados,
            sum(te.cantidad) FILTER (WHERE (te.situacion = 'TERMINADO'::text)) AS pendientes_entrega,
            sum(te.cantidad) FILTER (WHERE (te.equipo_id IS NULL)) AS sin_identificar,
            sum(te.cantidad) FILTER (WHERE (te.equipo_id IS NOT NULL)) AS identificados,
            sum(te.cantidad) FILTER (WHERE (te.situacion <> 'ENTREGADO'::text)) AS no_entregados,
            sum(te.cantidad) FILTER (WHERE ((te.situacion <> 'ENTREGADO'::text) AND ((tw.donde_se_hace = 'TALLER'::text) OR (te.situacion = ANY (ARRAY['RECOGIDO'::text, 'EN_TALLER'::text])) OR (te.recibido_en IS NOT NULL)))) AS por_entregar,
            max(te.terminado_en) AS fecha_ultimo_terminado
           FROM (trabajo_equipos te
             JOIN trabajos tw ON ((tw.id = te.trabajo_id)))
          WHERE (NOT te.anulado)
          GROUP BY te.trabajo_id
        )
 SELECT t.id AS trabajo_id,
    t.plan_id,
    t.tipo,
    t.estado,
    al.nivel_detalle,
    al.cantidad AS alcance_vigente,
    (COALESCE(e.identificados, (0)::bigint))::integer AS identificados,
    (COALESCE(e.sin_identificar, (0)::bigint))::integer AS sin_identificar,
    (COALESCE(e.terminados, (0)::bigint))::integer AS terminados,
    (GREATEST((COALESCE(al.cantidad, 0) - COALESCE(e.terminados, (0)::bigint)), (0)::bigint))::integer AS pendientes,
    (COALESCE(e.pendientes_entrega, (0)::bigint))::integer AS pendientes_entrega,
    (COALESCE(e.entregados, (0)::bigint))::integer AS entregados,
    ((al.cantidad IS NOT NULL) AND (al.cantidad > 0) AND (COALESCE(e.terminados, (0)::bigint) >= al.cantidad)) AS completo,
    e.fecha_ultimo_terminado,
    (cierre.motivo IS NULL) AS se_puede_cerrar,
    cierre.motivo AS motivo_no_cerrable
   FROM (((trabajos t
     LEFT JOIN alcance al ON ((al.trabajo_id = t.id)))
     LEFT JOIN equipos e ON ((e.trabajo_id = t.id)))
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN ((auth.uid() IS NOT NULL) AND (NOT fn_es_oficina())) THEN 'Solo oficina y administración cierran trabajos'::text
                    WHEN (t.estado <> 'ABIERTO'::text) THEN 'El trabajo ya está cerrado'::text
                    WHEN (NOT (EXISTS ( SELECT 1
                       FROM servicios s
                      WHERE ((s.trabajo_id = t.id) AND (s.resultado = 'REALIZADO'::text) AND (NOT s.anulado))))) THEN 'Falta registrar el resultado REALIZADO'::text
                    WHEN (COALESCE(e.por_entregar, (0)::bigint) > 0) THEN format('Quedan %s equipos por entregar'::text, e.por_entregar)
                    ELSE NULL::text
                END AS motivo) cierre);;
ALTER VIEW public.v_trabajos_progreso SET (security_invoker = true);   -- el CREATE OR REPLACE no conserva las opciones de la vista

CREATE OR REPLACE FUNCTION public.fn_trabajo_terminar(p_clave uuid, p_trabajo_id bigint, p_nota text DEFAULT NULL::text, p_resuelto text DEFAULT NULL::text, p_con_cargo boolean DEFAULT NULL::boolean, p_fecha date DEFAULT NULL::date, p_fecha_envio date DEFAULT NULL::date, p_resultado text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_equipos_nuevos jsonb DEFAULT NULL::jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev    text;
  v_quien   record;
  v_t       public.trabajos;
  v_codigo  text;
  v_nota    text := nullif(btrim(p_nota), '');
  v_falta   bigint;
  v_cierra  boolean := true;
  v_equipos bigint[] := coalesce(p_equipos, '{}');
  v_nuevos  jsonb := p_equipos_nuevos;
  v_nuevo   jsonb;
  v_creados bigint[] := '{}';
  v_todos   bigint[];
  v_id      bigint;
  v_e       public.equipos;
  v_centro  bigint;
  v_plan    text;
begin
  -- Cerrojo por clave y «usuario sin perfil activo»: fn_evento_existente. Un reintento devuelve el mismo trabajo.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  -- Terminan los tres perfiles (decisión del administrador, 15/12 23:12). El técnico, solo los trabajos suyos o sin asignar.
  if v_quien.rol is null or v_quien.rol not in ('tecnico', 'oficina', 'administracion') then
    raise exception 'Tu perfil no termina trabajos';
  end if;

  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_quien.rol = 'tecnico' and v_t.tecnico_id is not null and v_t.tecnico_id <> v_quien.autor then
    raise exception 'El trabajo % no es tuyo', p_trabajo_id;
  end if;
  if v_t.estado <> 'ABIERTO' then
    raise exception 'El trabajo % no está abierto (estado %)', p_trabajo_id, v_t.estado;
  end if;
  select tt.codigo into v_codigo from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo;

  if array_ndims(v_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;
  if array_position(v_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- Equipos nuevos: [{modelo, numero_serie}, ...] (instalados, alquilados o fabricados que se quedan).
  if v_nuevos is not null and jsonb_typeof(v_nuevos) = 'null' then v_nuevos := null; end if;
  if v_nuevos is not null then
    if jsonb_typeof(v_nuevos) <> 'array' then
      raise exception 'Los equipos nuevos tienen que ser una lista';
    end if;
    for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
      if jsonb_typeof(v_nuevo) <> 'object' or nullif(btrim(v_nuevo ->> 'modelo'), '') is null
         or nullif(btrim(v_nuevo ->> 'numero_serie'), '') is null then
        raise exception 'Cada equipo nuevo necesita modelo y número de serie';
      end if;
    end loop;
  end if;
  if v_codigo not in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    raise exception 'Un trabajo de este tipo no lleva equipos al terminar';
  end if;
  if v_codigo = 'DES' and jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
    raise exception 'En una desinstalación se retiran equipos que ya existen: no se dan de alta nuevos';
  end if;
  if v_codigo = 'FAB' and cardinality(v_equipos) > 0 then
    raise exception 'En una fabricación se dan de alta equipos nuevos (los que se quedan), no equipos que ya existen';
  end if;

  case v_codigo
    when 'INC', 'DIA', 'REM' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if p_resuelto is null or p_resuelto not in ('RESUELTO', 'PASA_A_OTRO') then
        raise exception 'Hay que indicar si está resuelto (RESUELTO) o pasa a otro trabajo (PASA_A_OTRO)';
      end if;
      -- Con o sin cargo lo marca solo la oficina (o administración), al terminar o después (fn_trabajo_remoto_cargo): decide si lleva pedido.
      if p_con_cargo is not null and (v_codigo <> 'REM' or v_quien.rol = 'tecnico') then
        raise exception 'Solo la oficina marca si la asistencia remota es con cargo';
      end if;
    when 'INS', 'DES' then
      if p_fecha is null then
        raise exception 'Falta la fecha de la %', case v_codigo when 'INS' then 'instalación' else 'desinstalación' end;
      end if;
      if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) = 0 then
        raise exception 'Faltan los equipos %', case v_codigo when 'INS' then 'instalados' else 'retirados' end;
      end if;
      select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
      if v_falta is not null then
        raise exception 'El equipo % no existe', v_falta;
      end if;
    when 'PRE', 'EST' then
      if p_fecha_envio is null then
        raise exception 'Falta la fecha de envío';
      end if;
      if p_resultado is null or p_resultado not in ('ACEPTADO', 'RECHAZADO', 'PENDIENTE') then
        raise exception 'Hay que indicar el resultado: ACEPTADO, RECHAZADO o PENDIENTE';
      end if;
      -- Pendiente: se anotan los datos y el trabajo sigue abierto hasta que haya respuesta.
      v_cierra := p_resultado <> 'PENDIENTE';
    when 'FAB', 'ALQ', 'INT' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if v_codigo = 'ALQ' then
        select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
        if v_falta is not null then
          raise exception 'El equipo % no existe', v_falta;
        end if;
      end if;
    else
      raise exception 'Un trabajo de tipo % no se termina aquí: se termina con su resultado y su cierre', coalesce(v_codigo, v_t.tipo);
  end case;

  -- R-067 P1-1 / R-059: no se cierra con equipos del trabajo FÍSICAMENTE fuera del cliente o sin entregar, sea cual sea donde_se_hace:
  --   · RECOGIDO o EN_TALLER: siempre bloquea. · EN_CLIENTE (nunca recogido) y ENTREGADO: no bloquean.
  --   · TERMINADO o PARCIAL: bloquea si el trabajo es del taller o si el equipo llegó a entrar en el taller (recibido_en, desde un trabajo del centro).
  if v_cierra then
    select coalesce(sum(te.cantidad), 0) into v_falta from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado
       and (te.situacion in ('RECOGIDO', 'EN_TALLER')
            or (te.situacion in ('PARCIAL', 'TERMINADO') and (v_t.donde_se_hace = 'TALLER' or te.recibido_en is not null)));
    if v_falta > 0 then
      raise exception 'Quedan % equipos por entregar', v_falta;
    end if;
  end if;

  -- Equipos (decisión del administrador, 15/12 23:20).
  if v_codigo in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    v_centro := coalesce((select pl.centro_id from public.planes pl where pl.id = v_t.plan_id), v_t.centro_id);
    if v_codigo <> 'FAB' and v_centro is null then
      raise exception 'El trabajo % no tiene centro: no se pueden dar de alta ni de baja equipos', p_trabajo_id;
    end if;
    if v_codigo = 'DES' then
      -- BAJA en el centro y fuera de su plan.
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % ya está de baja', v_id;
        end if;
        if v_e.centro_id is distinct from v_centro then
          raise exception 'El equipo % no está en el centro del trabajo', v_id;
        end if;
        update public.equipos set activo = false where id = v_id;
        update public.plan_equipos pe set baja_en = greatest(pe.alta_en, p_fecha) where pe.equipo_id = v_id and pe.baja_en is null;
      end loop;
    else
      -- INS y ALQ: equipos que ya existen, al centro. (FAB: solo equipos nuevos.)
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % está de baja', v_id;
        end if;
        if v_e.centro_id is not null and v_e.centro_id <> v_centro then
          raise exception 'El equipo % está en otro centro', v_id;
        end if;
        update public.equipos set centro_id = v_centro, en_alquiler = (en_alquiler or v_codigo = 'ALQ') where id = v_id;
      end loop;
      -- Equipos nuevos: ALTA. En FAB, sin centro (propios, listos para instalar, alquilar o mantener).
      if v_nuevos is not null then
        for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
          insert into public.equipos (centro_id, modelo, numero_serie, alta_desde, en_alquiler)
          values (case when v_codigo = 'FAB' then null else v_centro end, btrim(v_nuevo ->> 'modelo'), btrim(v_nuevo ->> 'numero_serie'),
                  case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_codigo = 'ALQ')
          returning id into v_id;
          v_creados := v_creados || v_id;
        end loop;
      end if;
      -- INS: listos para su mantenimiento. Entran en el plan del trabajo o, sin plan, en el único plan activo del centro.
      -- Sin ninguno, se quedan en el centro y los recoge el plan que se cree desde esta instalación.
      if v_codigo = 'INS' then
        v_plan := v_t.plan_id;
        if v_plan is null then
          select case when count(*) = 1 then min(pl.id) end into v_plan from public.planes pl where pl.centro_id = v_centro and pl.activo;
        end if;
        if v_plan is not null then
          insert into public.plan_equipos (plan_id, equipo_id, alta_en)
          select v_plan, e, p_fecha from unnest(v_equipos || v_creados) e
          on conflict (plan_id, equipo_id) where baja_en is null do nothing;
        end if;
      end if;
    end if;
  end if;
  v_todos := v_equipos || v_creados;

  insert into public.trabajo_terminados as x (trabajo_id, nota, resuelto, con_cargo, fecha, fecha_envio, resultado, equipos, creado_por)
  values (p_trabajo_id, v_nota,
          case when v_codigo in ('INC', 'DIA', 'REM') then p_resuelto end,
          case when v_codigo = 'REM' then p_con_cargo end,
          case when v_codigo in ('INS', 'DES') then p_fecha end,
          case when v_codigo in ('PRE', 'EST') then p_fecha_envio end,
          case when v_codigo in ('PRE', 'EST') then p_resultado end,
          case when v_codigo in ('INS', 'DES', 'ALQ', 'FAB') then v_todos else '{}' end,
          v_quien.autor)
  on conflict (trabajo_id) do update
    set nota = coalesce(excluded.nota, x.nota), resuelto = excluded.resuelto, con_cargo = excluded.con_cargo, fecha = excluded.fecha,
        fecha_envio = excluded.fecha_envio, resultado = excluded.resultado, equipos = excluded.equipos, actualizado_en = now();

  if v_cierra then
    update public.trabajos set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor where id = p_trabajo_id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_terminar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('codigo_tipo', v_codigo, 'cerrado', v_cierra, 'nota', v_nota, 'resuelto', p_resuelto, 'con_cargo', p_con_cargo,
                       'resultado', p_resultado, 'fecha', p_fecha, 'fecha_envio', p_fecha_envio, 'equipos', to_jsonb(v_equipos), 'equipos_creados', to_jsonb(v_creados)),
    p_origen, v_quien.autor);
  return p_trabajo_id;
end $function$;

CREATE OR REPLACE FUNCTION public.fn_equipos_ubicacion()
 RETURNS TABLE(equipo_id bigint, plan_id text, situacion text, situacion_desde timestamp with time zone, terminado_en date, entregado_en date, donde_se_hace text, trabajo_id bigint, trabajo_visible boolean, trabajos_abiertos integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is not null and public.fn_mi_rol() is null then
    return;                   -- cuenta sin perfil activo: nada
  end if;
  -- Los datos del trabajo (id, plan, fechas, lugar y recuento) solo si el perfil puede verlo (oficina,
  -- su técnico o, si no tiene técnico, cualquier técnico); si no, solo la ubicación física;
  -- la ubicación sí, para todos (revisión de #131).
  return query
  select u.equipo_id,
         case when u.visible then u.plan_id end,
         -- Sin acceso al trabajo: solo la ubicación física (en el taller o en el cliente)
         case when u.visible then u.situacion
              when u.fuera then 'EN_TALLER' else 'EN_CLIENTE' end,
         case when u.visible then u.actualizado_en end,
         case when u.visible then u.terminado_en end,
         case when u.visible then u.entregado_en end,
         case when u.visible then u.donde_se_hace end,
         case when u.visible then u.trabajo_id end,
         u.visible,
         case when u.visible then u.n end
  from (
    select distinct on (b.equipo_id)
           b.equipo_id, b.plan_id,
           -- Estado de taller anterior a una entrega (de otro trabajo, aunque ya esté cerrado): el
           -- equipo ya volvió al cliente, así que sale como ENTREGADO (revisión de #131).
           case when b.fuera and b.ultima_entrega is not null and b.actualizado_en <= b.ultima_entrega
                then 'ENTREGADO' else b.situacion end as situacion,
           b.actualizado_en, b.terminado_en, b.entregado_en,
           b.donde_se_hace, b.trabajo_id, b.visible,
           -- Una entrega posterior deja sin valor los estados de taller anteriores de otro trabajo
           -- (revisión de #131). Solo ENTREGADO cuenta como entrega: TERMINADO en el CENTRO no.
           (b.fuera and (b.ultima_entrega is null or b.actualizado_en > b.ultima_entrega)) as fuera,
           -- Recuento solo de los trabajos abiertos que este perfil puede ver (revisión de #131):
           -- no revela que existe un trabajo ajeno del mismo equipo.
           (count(*) filter (where b.visible) over (partition by b.equipo_id))::integer as n
    from (
      select te.equipo_id, te.id as te_id, w.plan_id, te.situacion, te.actualizado_en, te.terminado_en,
             te.entregado_en, w.donde_se_hace, w.id as trabajo_id,
             -- Fuera del cliente: recogido o en taller, o parcial/terminado en un trabajo de TALLER
             -- (en un trabajo en el CENTRO, terminado significa mantenido allí).
             (te.situacion in ('RECOGIDO', 'EN_TALLER')
              or (te.situacion in ('PARCIAL', 'TERMINADO') and (w.donde_se_hace = 'TALLER' or te.recibido_en is not null))) as fuera,
             -- Mismo criterio que tecnico_lee / fn_trabajo_es_mio: el suyo o uno sin técnico.
             coalesce(auth.uid() is null or public.fn_es_oficina()
                      or (public.fn_es_tecnico() and (w.tecnico_id is null or w.tecnico_id = auth.uid())),
                      false) as visible,
             -- Última entrega del equipo en cualquier trabajo (abierto o ya cerrado)
             (select max(x.actualizado_en) from public.trabajo_equipos x
               where x.equipo_id = te.equipo_id and not x.anulado and x.situacion = 'ENTREGADO') as ultima_entrega
      from public.trabajo_equipos te
      join public.trabajos w on w.id = te.trabajo_id
      where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null
    ) b
    order by b.equipo_id,
             (b.fuera and (b.ultima_entrega is null or b.actualizado_en > b.ultima_entrega)) desc,
             b.actualizado_en desc, b.te_id desc
  ) u;
end;
$function$;
