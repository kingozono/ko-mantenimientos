-- 21/12/2026: renombrada de 20261220235000 a 20261221110000 para aplicarse después de la 20261220230000 (#548) y la 20261221090000 (#547).
-- Ninguna de las dos redefine lo que esta toca. Añade la sección 7 (fn_trabajo_entregar con el criterio de custodia).
-- REHECHA el 20/12/2026 por decisión de administración (22:41: «corregir los 4 fallos y rehacer la migración con fecha de
-- hoy»). Sustituye al PR #495 (20261216130000, fecha anterior a migraciones ya aplicadas). Ninguna migración posterior en
-- main ni en los PR abiertos redefine las funciones que esta toca (comprobado el 20/12). Corrige los P1 del dictamen del
-- 16/12 sobre 7d00a0b: P1-1 (fn_trabajo_identificar con el criterio de custodia común) y P1-3 (bloques con distinta
-- custodia); P1-2 y P1-4 están en el ensayo y en la vuelta atrás.
-- BD-14 · D-T2 = C (decisión del administrador, 15/12/2026 23:12): se puede recibir en el taller un equipo de un trabajo «en el centro»
-- SIN cambiar el trabajo. Sustituye a D-T2 = B de la 170000 (que mandaba abrir una reparación en taller).
--   · fn_trabajo_recibir: se quita el bloqueo «El trabajo % se hace en el centro: sus equipos no se reciben en el taller». Misma firma y mismo cuerpo.
--   · fn_transporte_prever: se quita el rechazo de una ENTRADA de equipos en un trabajo del centro. Misma firma y mismo cuerpo.
-- El trabajo conserva su «dónde se hace» (CENTRO). La fila del equipo pasa a EN_TALLER como en cualquier recepción.
-- D-T3 = A (entregado al dárselo a la agencia), D-T4 (sin justificante) y D-T1 (cada envío lleva su propio medio: transportes.medio) ya los cumple la 170000.
-- «Lo trae el técnico» (TECNICO) ya está en la 180000. Depende de la 20261215200000 (ver el P1 más abajo).
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261221110000_recibir_trabajo_en_centro.sql.

-- P1 de la revisión (16/12/2026): un equipo recibido en el taller desde un trabajo «en el centro» se perdía al cerrar el trabajo (la guarda solo miraba
-- donde_se_hace = 'TALLER'). Ahora el cierre y la ubicación miran la SITUACIÓN DEL EQUIPO:
--   · trabajo_equipos.recibido_en (nueva): marca la fila que ha entrado en el taller con fn_trabajo_recibir (también la fila partida de una recepción parcial).
--   · Una fila RECOGIDO o EN_TALLER nunca deja cerrar el trabajo, sea del taller o del centro (cubre también fn_trabajo_recoger sobre un trabajo del centro).
--   · Una fila recibida en el taller (recibido_en) y aún no ENTREGADA exige entrega aunque ya esté TERMINADO o PARCIAL, también en un trabajo del centro.
--   · Se aplica en v_trabajos_progreso (fn_trabajo_cerrar), en fn_trabajo_terminar y en fn_equipos_ubicacion (el equipo recibido sigue «fuera» hasta entregarse).
-- Esta migración necesita la 20261216100000 (fn_trabajo_terminar de 13 parámetros, BD-17): se aplica DESPUÉS de ella (por eso lleva fecha posterior a la 110000).
alter table public.trabajo_equipos add column recibido_en timestamptz;

-- P1 de Codex sobre f4d07e1: recuperar la custodia de las filas que ya están fuera del cliente ANTES de aplicar el criterio nuevo
-- (si no, se quedarían sin poder entregarse). Solo con pruebas, sin marcar a ciegas lo mantenido en el cliente:
--   a) RECOGIDO o EN_TALLER: están fuera del cliente por definición.
--   b) PARCIAL o TERMINADO con un evento «trabajo_recibir» sobre esa misma fila: entró en el taller.
--   c) Si queda alguna fila PARCIAL o TERMINADA, sin entregar, de un trabajo ABIERTO del centro que tuvo recogida o recepción y no
--      se ha podido demostrar, la migración SE DETIENE: hay que revisarla a mano antes de aplicar (nunca se pierde en silencio).
update public.trabajo_equipos te
   set recibido_en = coalesce(
         (select min(e.ocurrido_en) from public.eventos e
           where e.tipo = 'trabajo_recibir' and e.tabla = 'trabajo_equipos' and e.registro_id = te.id::text),
         te.actualizado_en, now())
 where te.recibido_en is null and not te.anulado and te.situacion in ('RECOGIDO', 'EN_TALLER');
update public.trabajo_equipos te
   set recibido_en = (select min(e.ocurrido_en) from public.eventos e
                       where e.tipo = 'trabajo_recibir' and e.tabla = 'trabajo_equipos' and e.registro_id = te.id::text)
 where te.recibido_en is null and not te.anulado and te.situacion in ('PARCIAL', 'TERMINADO')
   and exists (select 1 from public.eventos e
                where e.tipo = 'trabajo_recibir' and e.tabla = 'trabajo_equipos' and e.registro_id = te.id::text);
do $$
declare v_dudosas text;
begin
  select string_agg(te.id::text, ', ' order by te.id) into v_dudosas
  from public.trabajo_equipos te
  join public.trabajos w on w.id = te.trabajo_id
  where w.estado = 'ABIERTO' and w.donde_se_hace = 'CENTRO' and not te.anulado
    and te.situacion in ('PARCIAL', 'TERMINADO') and te.recibido_en is null
    and exists (select 1 from public.eventos e
                 where (e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = w.id::text)
                    or (e.tipo = 'trabajo_recibir' and e.tabla = 'trabajo_equipos' and (e.datos ->> 'trabajo_id') = w.id::text));
  if v_dudosas is not null then
    raise exception 'Revisar a mano antes de aplicar: filas terminadas de trabajos del centro con recogida o recepción y sin custodia demostrada (trabajo_equipos: %)', v_dudosas;
  end if;
end $$;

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

CREATE OR REPLACE FUNCTION public.fn_trabajo_terminar(
  p_clave uuid, p_trabajo_id bigint, p_nota text default null, p_resuelto text default null, p_con_cargo boolean default null,
  p_fecha date default null, p_fecha_envio date default null, p_resultado text default null, p_equipos bigint[] default '{}',
  p_autor uuid default null, p_origen text default 'OFICINA', p_equipos_nuevos jsonb default null, p_cantidad integer default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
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
  -- BD-17: instalar o desinstalar POR CANTIDAD, sin identificar los equipos (decisión del administrador, 16/12 10:19: falta registrar el 99% del parque).
  if p_cantidad is not null then
    if v_codigo not in ('INS', 'DES') then
      raise exception 'La cantidad solo se indica al instalar o desinstalar';
    end if;
    if p_cantidad <= 0 then
      raise exception 'La cantidad tiene que ser mayor que cero';
    end if;
    if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
      raise exception 'O se indican los equipos o se indica la cantidad, no las dos cosas';
    end if;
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
        -- Sin lista: solo por cantidad, y solo si el trabajo no tiene ningún equipo identificado (si lo tiene, hay trazabilidad que registrar y
        -- aceptar una cantidad la tiraría).
        if p_cantidad is null then
          raise exception 'Faltan los equipos %', case v_codigo when 'INS' then 'instalados' else 'retirados' end;
        end if;
        if exists (select 1 from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and te.equipo_id is not null and not te.anulado) then
          raise exception 'El trabajo tiene equipos identificados: hay que indicarlos al terminar, no solo la cantidad';
        end if;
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

  -- R-067 P1-1 (corregido por R-059): no se cierra con equipos del trabajo que estén FÍSICAMENTE fuera del cliente o sin entregar, sea cual sea
  -- donde_se_hace (un trabajo sin plan nace en el taller y sus equipos pueden no haberse movido nunca):
  --   · RECOGIDO o EN_TALLER: siempre bloquea (el equipo ya salió del cliente).
  --   · TERMINADO o PARCIAL: bloquea si el trabajo es del taller o si el equipo llegó a entrar en el taller (recibido_en, desde un trabajo del centro).
  --   · EN_CLIENTE (nunca recogido) y ENTREGADO: no bloquean.
  -- Así un INC, DIA, REM… no deja un equipo recogido sin trabajo abierto, y un trabajo cuyos equipos nunca pasaron por el taller se termina sin inventar una recogida.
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

  insert into public.trabajo_terminados as x (trabajo_id, nota, resuelto, con_cargo, fecha, fecha_envio, resultado, equipos, cantidad_sin_identificar, creado_por)
  values (p_trabajo_id, v_nota,
          case when v_codigo in ('INC', 'DIA', 'REM') then p_resuelto end,
          case when v_codigo = 'REM' then p_con_cargo end,
          case when v_codigo in ('INS', 'DES') then p_fecha end,
          case when v_codigo in ('PRE', 'EST') then p_fecha_envio end,
          case when v_codigo in ('PRE', 'EST') then p_resultado end,
          case when v_codigo in ('INS', 'DES', 'ALQ', 'FAB') then v_todos else '{}' end,
          case when v_codigo in ('INS', 'DES') then p_cantidad end,
          v_quien.autor)
  on conflict (trabajo_id) do update
    set nota = coalesce(excluded.nota, x.nota), resuelto = excluded.resuelto, con_cargo = excluded.con_cargo, fecha = excluded.fecha,
        fecha_envio = excluded.fecha_envio, resultado = excluded.resultado, equipos = excluded.equipos, cantidad_sin_identificar = excluded.cantidad_sin_identificar, actualizado_en = now();

  if v_cierra then
    update public.trabajos set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor where id = p_trabajo_id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_terminar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('codigo_tipo', v_codigo, 'cerrado', v_cierra, 'nota', v_nota, 'resuelto', p_resuelto, 'con_cargo', p_con_cargo,
                       'resultado', p_resultado, 'fecha', p_fecha, 'fecha_envio', p_fecha_envio, 'equipos', to_jsonb(v_equipos), 'equipos_creados', to_jsonb(v_creados), 'cantidad', p_cantidad),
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


-- ---------------------------------------------------------------------------
-- 6. La custodia viaja con la fila (P1-1 de la revisión del 16/12/2026)
--    recibido_en = «desde cuándo está bajo nuestra custodia fuera del cliente» (entró en el taller o salió del cliente recogido). Si una fila con custodia
--    se parte, se identifica, se rectifica o cambia de situación, la marca no se puede perder: un equipo TERMINADO o PARCIAL de un trabajo del centro cuya
--    fila perdiera la marca dejaría de bloquear el cierre y se perdería.
--    · Cambio de situación en la misma fila (RECOGIDO o EN_TALLER -> TERMINADO o PARCIAL): lo hace el disparador trabajo_equipos_custodia.
--    · Filas nuevas que nacen de otra: fn_trabajo_equipo_terminar (parte de un bloque), fn_trabajo_identificar (una unidad del bloque), fn_rectificar
--      (la fila sustituta, salvo que se rectifique a «en el cliente») y fn_equipo_revision_resolver (al deshacer un movimiento) copian la marca.
--      Lo último es defensivo: deshacer un movimiento exige que la fila no se haya tocado desde que se creó el caso, y recibirla la toca; hoy no se puede alcanzar con
--      una fila con marca (por eso 082 no lo prueba). Se copia igualmente para que una futura función no pierda la custodia por un camino nuevo.
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_equipos_custodia() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if old.situacion in ('RECOGIDO', 'EN_TALLER') and new.situacion in ('TERMINADO', 'PARCIAL') and new.recibido_en is null then
    new.recibido_en := coalesce(old.recibido_en, now());
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajo_equipos_custodia() from public, anon, authenticated;
create trigger trabajo_equipos_custodia before update of situacion on public.trabajo_equipos
  for each row execute function public.fn_trabajo_equipos_custodia();

create or replace function public.fn_trabajo_equipo_terminar(p_clave uuid, p_trabajo_equipo_id bigint, p_fecha date, p_cantidad integer DEFAULT NULL::integer, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text;
  v_te   public.trabajo_equipos;
  v_id   bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- Orden de bloqueo común a todas las operaciones: primero el trabajo, después sus equipos.
  perform public.fn_trabajo_abierto(
    (select te.trabajo_id from public.trabajo_equipos te where te.id = p_trabajo_equipo_id));
  select * into v_te from public.trabajo_equipos te where te.id = p_trabajo_equipo_id for update;
  if not found or v_te.anulado then
    raise exception 'La fila % de equipos del trabajo no existe o está anulada', p_trabajo_equipo_id;
  end if;
  if v_te.situacion in ('TERMINADO', 'ENTREGADO') then
    raise exception 'Ya está terminado';
  end if;
  if v_te.situacion = 'EN_CLIENTE'
     and exists (select 1 from public.trabajos t where t.id = v_te.trabajo_id and t.donde_se_hace = 'TALLER') then
    raise exception 'El equipo sigue en el cliente: en un trabajo de taller, primero se recoge o se recibe en el taller';
  end if;
  if p_cantidad is not null and (v_te.equipo_id is not null or p_cantidad < 1 or p_cantidad > v_te.cantidad) then
    raise exception 'Cantidad % no válida para esta fila', p_cantidad;
  end if;

  if p_cantidad is not null and p_cantidad < v_te.cantidad then
    -- Se termina solo una parte del bloque: el resto sigue pendiente.
    update public.trabajo_equipos set cantidad = cantidad - p_cantidad, actualizado_por = p_autor, actualizado_en = now()
     where id = v_te.id;
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, terminado_en, actualizado_por, recibido_en)
    values (v_te.trabajo_id, null, p_cantidad, 'TERMINADO', p_fecha, p_autor, case when v_te.situacion in ('RECOGIDO', 'EN_TALLER') then coalesce(v_te.recibido_en, now()) else v_te.recibido_en end)
    returning id into v_id;
  else
    update public.trabajo_equipos
       set situacion = 'TERMINADO', terminado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
     where id = v_te.id;
    v_id := v_te.id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_equipo_terminar', 'trabajo_equipos', v_id::text,
    jsonb_build_object('trabajo_id', v_te.trabajo_id, 'fecha', p_fecha, 'cantidad', coalesce(p_cantidad, v_te.cantidad)),
    p_origen, p_autor);
  return v_id;
end $function$;

create or replace function public.fn_trabajo_identificar(p_clave uuid, p_trabajo_id bigint, p_modelo text DEFAULT NULL::text, p_numero_serie text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_equipo_id bigint DEFAULT NULL::bigint, p_modelo_id bigint DEFAULT NULL::bigint, p_trabajo_equipo_id bigint DEFAULT NULL::bigint, p_situacion text DEFAULT NULL::text, p_cantidad integer DEFAULT NULL::integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text;
  v_autor uuid;
  v_trabajo public.trabajos;
  v_centro bigint;
  v_bloque public.trabajo_equipos;
  v_equipo public.equipos;
  v_modelo_id bigint;
  v_serie text := public.fn_equipo_normalizar(p_numero_serie);
  v_candidatos bigint[];
  v_locales bigint[];
  v_centro_anterior bigint;
  v_vinculos bigint[];
  v_vinculo bigint;
  v_movimiento bigint;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select a.autor into v_autor from public.fn_autor_rol(p_autor) a;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;

  if p_trabajo_equipo_id is not null then
    -- #361 (P0-02): la fila física que eligió el técnico (en el cliente, en el taller…), no la primera por orden.
    select * into v_bloque from public.trabajo_equipos te
    where te.id = p_trabajo_equipo_id and te.trabajo_id = p_trabajo_id
    for update;
    if not found or v_bloque.anulado or v_bloque.equipo_id is not null
       or (p_situacion is not null and v_bloque.situacion is distinct from p_situacion)
       or (p_cantidad is not null and v_bloque.cantidad is distinct from p_cantidad) then
      raise exception 'Los equipos elegidos ya no están así (se han dividido, identificado o anulado). Vuelve a abrir el trabajo y elige de nuevo';
    end if;
  else
    -- Anotaciones anteriores sin fila elegida: solo si todas las unidades sin identificar están en el mismo sitio.
    -- P1-3 (dictamen del 16/12): con BD-16, la situación no basta: dos bloques TERMINADOS del mismo trabajo del centro
    -- pueden estar uno en el cliente y otro en el taller (recibido_en). Se compara situación Y custodia física.
    if (select count(distinct te.situacion || ':' || (te.recibido_en is not null)::text) from public.trabajo_equipos te
         where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado) > 1 then
      raise exception 'Hay equipos sin identificar en sitios distintos (en el cliente, en el taller…): no se sabe cuál es. Vuelve a abrir el trabajo y elige el equipo';
    end if;
    select * into v_bloque from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
    order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id
    limit 1 for update;
    if not found then
      raise exception 'No quedan equipos sin identificar en el trabajo %; si es un equipo de más, ajusta antes el alcance', p_trabajo_id;
    end if;
  end if;
  select coalesce((select p.centro_id from public.planes p where p.id = v_trabajo.plan_id), v_trabajo.centro_id) into v_centro;
  if v_centro is null then
    raise exception 'El trabajo no tiene centro: no se pueden identificar equipos';
  end if;

  if p_equipo_id is not null then
    select * into v_equipo from public.equipos
    where id = public.fn_equipo_id_vigente(p_equipo_id) and activo and centro_id = v_centro;
    if not found then raise exception 'El equipo seleccionado no está activo en el centro del trabajo'; end if;
  else
    if p_modelo_id is null then
      v_modelo_id := public.fn_equipo_modelo(p_modelo);
    else
      select id into v_modelo_id from public.modelos_equipos where id = p_modelo_id and activo;
      if not found then raise exception 'El modelo no existe o está de baja'; end if;
    end if;
    select array_agg(e.id), array_agg(e.id) filter (where e.centro_id = v_centro)
      into v_candidatos, v_locales from public.equipos e
    where e.activo and e.modelo_id = v_modelo_id and e.numero_serie_norm = v_serie;
    if cardinality(v_locales) = 1 then
      select * into v_equipo from public.equipos where id = v_locales[1];
    elsif cardinality(v_candidatos) > 1 then
      raise exception 'Hay varios equipos con ese modelo y serie. Selecciona el equipo del centro o pide a administración que revise el caso';
    elsif cardinality(v_candidatos) = 1 then
      select * into v_equipo from public.equipos where id = v_candidatos[1];
    else
      insert into public.equipos(centro_id, modelo, modelo_id, numero_serie, alta_desde, creado_por)
      values (v_centro, p_modelo, p_modelo_id, p_numero_serie,
              case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_autor)
      returning * into v_equipo;
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and not te.anulado and te.equipo_id = v_equipo.id) then
    raise exception 'El equipo ya está identificado en el trabajo';
  end if;

  if v_equipo.centro_id is distinct from v_centro then
    -- P1-1 (dictamen del 16/12 sobre 7d00a0b): el MISMO criterio de custodia que el cierre, la ubicación y la vista
    -- (recogido o en taller, o parcial/terminado en un trabajo del taller o con la marca recibido_en), mirado en la tabla y
    -- no en lo que fn_equipos_ubicacion enseña a este perfil. Una entrega posterior del equipo deja sin valor la custodia.
    if exists (
      select 1 from public.trabajo_equipos te join public.trabajos w on w.id = te.trabajo_id
      where te.equipo_id = v_equipo.id and not te.anulado and w.estado = 'ABIERTO'
        and (te.situacion in ('RECOGIDO', 'EN_TALLER')
             or (te.situacion in ('PARCIAL', 'TERMINADO') and (w.donde_se_hace = 'TALLER' or te.recibido_en is not null)))
        and not exists (select 1 from public.trabajo_equipos x
                        where x.equipo_id = te.equipo_id and not x.anulado and x.situacion = 'ENTREGADO'
                          and x.actualizado_en > te.actualizado_en)
    ) then
      raise exception 'El equipo está fuera del centro en otro trabajo abierto. Administración debe revisar el movimiento';
    end if;
    v_centro_anterior := v_equipo.centro_id;
    update public.equipos set centro_id = v_centro where id = v_equipo.id;
    with bajas as (
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy)
      where equipo_id = v_equipo.id and baja_en is null
      returning id
    )
    select array_agg(id) into v_vinculos from bajas;
  end if;
  if v_trabajo.plan_id is not null then
    insert into public.plan_equipos(plan_id, equipo_id, alta_en)
    values (v_trabajo.plan_id, v_equipo.id, v_hoy)
    on conflict (plan_id, equipo_id) where baja_en is null do nothing
    returning id into v_vinculo;
  end if;

  if v_equipo.centro_id is distinct from v_centro then
    insert into public.equipos_revision
      (tipo, equipo_id, centro_anterior_id, centro_nuevo_id, trabajo_id, vinculos_anteriores, vinculo_nuevo_id)
    values ('MOVIMIENTO', v_equipo.id, v_centro_anterior, v_centro, p_trabajo_id, coalesce(v_vinculos, '{}'), v_vinculo)
    returning id into v_movimiento;
  end if;

  update public.trabajo_equipos
  set cantidad = greatest(cantidad - 1, 1), anulado = (cantidad = 1),
      actualizado_por = v_autor, actualizado_en = now()
  where id = v_bloque.id;

  insert into public.trabajo_equipos
    (trabajo_id, equipo_id, cantidad, situacion, terminado_en, entregado_en, actualizado_por, recibido_en)
  values (p_trabajo_id, v_equipo.id, 1, v_bloque.situacion, v_bloque.terminado_en, v_bloque.entregado_en, v_autor, v_bloque.recibido_en);

  perform public.fn_evento_registrar(p_clave, 'trabajo_identificar', 'equipos', v_equipo.id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'modelo', v_equipo.modelo, 'numero_serie', v_equipo.numero_serie,
      'movimiento_id', v_movimiento, 'trabajo_equipo_id', v_bloque.id, 'centro_anterior_id', v_centro_anterior, 'centro_id', v_centro),
    p_origen, v_autor);
  return v_equipo.id;
end;
$function$;

create or replace function public.fn_rectificar(p_clave uuid, p_tabla text, p_registro_id bigint, p_motivo text, p_situacion text DEFAULT 'EN_TALLER'::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev        text;
  v_autor       uuid;
  v_rol         text;
  v_trabajo_id  bigint;
  v_trabajo     public.trabajos;
  v_dueno       uuid;
  v_serv        public.servicios;
  v_te          public.trabajo_equipos;
  v_sust        bigint;
  v_rect        bigint;
  v_real        public.servicios;
  v_prog        record;
  v_nuevo       bigint;
  v_parcial     bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'La rectificación necesita un motivo';
  end if;
  if p_tabla not in ('servicios', 'trabajo_equipos') then
    raise exception 'No se puede rectificar % desde aquí', coalesce(p_tabla, '?');
  end if;

  -- Con sesión manda el usuario de la sesión; p_autor solo cuenta sin sesión (oficina por SQL, pruebas).
  v_autor := coalesce(auth.uid(), p_autor);
  if v_autor is not null then
    select u.rol into v_rol from public.usuarios u where u.id = v_autor and u.activo;
    if v_rol is null then
      raise exception 'Usuario sin perfil activo: no puede rectificar';
    end if;
  end if;

  -- Trabajo afectado (orden de bloqueo: primero el trabajo, después el registro).
  if p_tabla = 'servicios' then
    select s.trabajo_id into v_trabajo_id from public.servicios s where s.id = p_registro_id;
  else
    select te.trabajo_id into v_trabajo_id from public.trabajo_equipos te where te.id = p_registro_id;
  end if;
  if v_trabajo_id is not null then
    select * into v_trabajo from public.trabajos t where t.id = v_trabajo_id for update;
  end if;

  -- Técnico: se comprueba antes de bloquear el registro (en un trabajo cerrado no puede bloquearlo,
  -- y el aviso debe decir el motivo real).
  if v_rol = 'tecnico' then
    if p_tabla = 'servicios' then
      select s.creado_por into v_dueno from public.servicios s where s.id = p_registro_id;
    else
      select te.actualizado_por into v_dueno from public.trabajo_equipos te where te.id = p_registro_id;
    end if;
    if v_trabajo_id is null or coalesce(v_trabajo.estado, '') <> 'ABIERTO' or v_dueno is distinct from v_autor then
      raise exception 'Solo puedes rectificar tus registros mientras el trabajo está abierto';
    end if;
    -- Misma regla que fn_trabajo_abierto sobre la fila del trabajo ya bloqueada: si la oficina lo
    -- reasignó a otro técnico, ya no es suyo.
    if v_trabajo.tecnico_id is not null and v_trabajo.tecnico_id <> v_autor then
      raise exception 'El trabajo % no es tuyo', v_trabajo_id;
    end if;
  end if;

  if p_tabla = 'servicios' then
    select * into v_serv from public.servicios s where s.id = p_registro_id for update;
    if not found or v_serv.anulado then
      raise exception 'El servicio % no existe o ya está anulado', p_registro_id;
    end if;
    v_dueno := v_serv.creado_por;
  else
    select * into v_te from public.trabajo_equipos te where te.id = p_registro_id for update;
    if not found or v_te.anulado then
      raise exception 'La fila % de equipos del trabajo no existe o ya está anulada', p_registro_id;
    end if;
    v_dueno := v_te.actualizado_por;
  end if;

  if v_rol = 'tecnico' then
    if v_trabajo_id is null or coalesce(v_trabajo.estado, '') <> 'ABIERTO' or v_dueno is distinct from v_autor then
      raise exception 'Solo puedes rectificar tus registros mientras el trabajo está abierto';
    end if;
  end if;
  if v_trabajo.estado = 'ANULADO' then
    raise exception 'El trabajo % está anulado', v_trabajo_id;
  end if;

  -- ===== Servicio: se anula y el vencimiento se recalcula solo =====
  if p_tabla = 'servicios' then
    update public.servicios set anulado = true where id = v_serv.id;
    insert into public.rectificaciones (tabla, registro_id, motivo, autor)
    values ('servicios', v_serv.id, trim(p_motivo), v_autor)
    returning id into v_rect;

  -- ===== Fila de equipos: se anula y se sustituye; después se recalcula el servicio =====
  else
    if p_situacion not in ('EN_CLIENTE', 'RECOGIDO', 'EN_TALLER', 'PARCIAL') then
      raise exception 'Situación % no permitida al rectificar', coalesce(p_situacion, '?');
    end if;
    update public.trabajo_equipos set anulado = true, actualizado_en = now() where id = v_te.id;
    -- La custodia no se pierde al rectificar: si la fila estaba fuera del cliente y la nueva situación no es «en el cliente», conserva la marca.
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, actualizado_por, recibido_en)
    values (v_te.trabajo_id, v_te.equipo_id, v_te.cantidad, p_situacion, v_autor,
            case when p_situacion = 'EN_CLIENTE' then null else case when v_te.situacion in ('RECOGIDO', 'EN_TALLER') then coalesce(v_te.recibido_en, now()) else v_te.recibido_en end end)
    returning id into v_sust;
    insert into public.rectificaciones (tabla, registro_id, sustituto_id, motivo, autor)
    values ('trabajo_equipos', v_te.id, v_sust, trim(p_motivo), v_autor)
    returning id into v_rect;

    select * into v_real from public.servicios s
     where s.trabajo_id = v_te.trabajo_id and s.resultado = 'REALIZADO' and not s.anulado
     for update;
    if found then
      select * into v_prog from public.v_trabajos_progreso vp where vp.trabajo_id = v_te.trabajo_id;

      if v_prog.alcance_vigente is not null and not v_prog.completo then
        -- Deja de estar completo: se anula el REALIZADO y se recupera el PARCIAL.
        update public.servicios set anulado = true where id = v_real.id;
        insert into public.rectificaciones (tabla, registro_id, motivo, autor)
        values ('servicios', v_real.id, 'Consecuencia de la rectificación ' || v_rect || ': ' || trim(p_motivo), v_autor);

        select s.id into v_parcial from public.servicios s
         where s.trabajo_id = v_te.trabajo_id and s.resultado = 'PARCIAL' and not s.anulado;
        if v_parcial is null and v_prog.terminados > 0 then
          insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, creado_por)
          values (v_real.plan_id, v_real.trabajo_id, v_real.tipo, 'PARCIAL',
                  coalesce(v_prog.fecha_ultimo_terminado, v_real.fecha), v_autor);
        end if;

      elsif v_real.fecha_renovacion is not null
            and v_prog.fecha_ultimo_terminado is not null
            and v_prog.fecha_ultimo_terminado <> v_real.fecha_renovacion then
        -- Sigue completo pero cambia el último equipo terminado: nueva fecha de renovación.
        update public.servicios set anulado = true where id = v_real.id;
        insert into public.servicios
          (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, periodicidad_confirmada, notas, creado_por)
        values
          (v_real.plan_id, v_real.trabajo_id, v_real.tipo, 'REALIZADO', v_real.fecha, v_prog.fecha_ultimo_terminado,
           v_real.periodicidad_confirmada, v_real.notas, v_real.creado_por)
        returning id into v_nuevo;
        insert into public.rectificaciones (tabla, registro_id, sustituto_id, motivo, autor)
        values ('servicios', v_real.id, v_nuevo,
                'Consecuencia de la rectificación ' || v_rect || ': ' || trim(p_motivo), v_autor);
      end if;
    end if;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'rectificar', 'rectificaciones', v_rect::text,
    jsonb_build_object('tabla', p_tabla, 'registro_id', p_registro_id, 'sustituto_id', v_sust,
                       'trabajo_id', v_trabajo_id, 'motivo', trim(p_motivo)),
    p_origen, v_autor);
  return v_rect;
end $function$;

create or replace function public.fn_equipo_revision_resolver(p_clave uuid, p_caso_id bigint, p_decision text, p_motivo text, p_equipo_destino_id bigint DEFAULT NULL::bigint, p_autor uuid DEFAULT NULL::uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien record;
  v_prev text;
  v_caso public.equipos_revision;
  v_equipo public.equipos;
  v_destino public.equipos;
  v_otro public.equipos;
  v_fila public.trabajo_equipos;
  v_trabajo public.trabajos;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_resultado bigint;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración resuelve la revisión de equipos';
  end if;
  if p_clave is null or nullif(trim(p_motivo), '') is null then
    raise exception 'Se requieren clave de operación y motivo';
  end if;
  if p_decision is null or p_decision not in ('UNIR', 'SE_MOVIO', 'DESHACER_MOVIMIENTO', 'SON_DISTINTOS') then
    raise exception 'Decisión no válida';
  end if;

  -- Para deshacer, se bloquea el trabajo antes del catálogo, como en la recogida.
  if p_decision = 'DESHACER_MOVIMIENTO' then
    select t.* into v_trabajo from public.trabajos t
    join public.equipos_revision r on r.trabajo_id = t.id
    where r.id = p_caso_id for update of t;
  end if;
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;

  select * into v_caso from public.equipos_revision where id = p_caso_id and resuelto_en is null for update;
  if not found then raise exception 'El caso no existe o ya está resuelto'; end if;
  select * into v_equipo from public.equipos where id = v_caso.equipo_id;
  v_resultado := v_equipo.id;

  if v_caso.tipo = 'MOVIMIENTO' then
    if p_decision = 'DESHACER_MOVIMIENTO' then
      if v_equipo.centro_id is distinct from v_caso.centro_nuevo_id or v_trabajo.estado is distinct from 'ABIERTO'
        or exists (select 1 from public.equipos_revision r
          where r.tipo = 'MOVIMIENTO' and r.equipo_id = v_equipo.id and r.id > v_caso.id)
        or exists (select 1 from public.plan_equipos pe
          where pe.equipo_id = v_equipo.id and pe.baja_en is null and pe.id is distinct from v_caso.vinculo_nuevo_id)
      then raise exception 'El equipo o el trabajo han cambiado; revisa sus vínculos antes de deshacer'; end if;

      select * into v_fila from public.trabajo_equipos
      where equipo_id = v_equipo.id and trabajo_id = v_caso.trabajo_id and not anulado for update;
      if not found or v_fila.actualizado_en is distinct from v_caso.creado_en then
        raise exception 'La unidad del trabajo ha cambiado; revisa el trabajo antes de deshacer';
      end if;
      update public.trabajo_equipos set anulado = true, actualizado_por = v_quien.autor, actualizado_en = now()
      where id = v_fila.id;
      insert into public.trabajo_equipos (trabajo_id, situacion, terminado_en, entregado_en, actualizado_por, recibido_en)
      values (v_fila.trabajo_id, v_fila.situacion, v_fila.terminado_en, v_fila.entregado_en, v_quien.autor, v_fila.recibido_en);
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy) where id = v_caso.vinculo_nuevo_id;
      update public.plan_equipos set baja_en = null where id = any(v_caso.vinculos_anteriores);
      update public.equipos set centro_id = v_caso.centro_anterior_id where id = v_equipo.id;
    elsif p_decision <> 'SE_MOVIO' then
      raise exception 'Un movimiento se confirma o se deshace';
    end if;
  elsif p_decision = 'UNIR' then
    if v_caso.otro_equipo_id is not null
      and p_equipo_destino_id is distinct from v_equipo.id and p_equipo_destino_id is distinct from v_caso.otro_equipo_id
    then raise exception 'El destino tiene que ser uno de los equipos del caso'; end if;
    if p_equipo_destino_id = v_equipo.id and v_caso.otro_equipo_id is not null then
      select * into v_equipo from public.equipos where id = v_caso.otro_equipo_id;
    end if;
    select * into v_destino from public.equipos where id = p_equipo_destino_id and activo;
    if not found or not v_equipo.activo or v_destino.id = v_equipo.id then
      raise exception 'El origen y el destino deben ser equipos activos y distintos';
    end if;
    if exists (select 1 from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
      where te.equipo_id = v_equipo.id and not te.anulado and t.estado = 'ABIERTO')
      or exists (select 1 from public.equipos_revision r where r.tipo = 'MOVIMIENTO'
        and r.resuelto_en is null and r.equipo_id in (v_equipo.id, v_destino.id)) then
      raise exception 'Resuelve los movimientos y trabajos abiertos antes de unir los equipos';
    end if;

    -- Los vínculos vigentes solo se pasan al destino si pertenecen a su centro actual.
    with bajas as (
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy)
      where equipo_id = v_equipo.id and baja_en is null returning plan_id
    )
    insert into public.plan_equipos(plan_id, equipo_id, alta_en)
    select b.plan_id, v_destino.id, v_hoy from bajas b
    join public.planes p on p.id = b.plan_id where p.centro_id = v_destino.centro_id
    on conflict (plan_id, equipo_id) where baja_en is null do nothing;
    update public.equipos set activo = false, baja_en = now(), sustituido_por = v_destino.id where id = v_equipo.id;
    v_resultado := v_destino.id;
  elsif p_decision = 'SON_DISTINTOS' then
    if v_caso.otro_equipo_id is not null then
      select * into v_otro from public.equipos where id = v_caso.otro_equipo_id;
      if v_equipo.activo and v_otro.activo and v_equipo.modelo_id = v_otro.modelo_id
        and v_equipo.numero_serie_norm = v_otro.numero_serie_norm then
        raise exception 'Corrige primero el modelo o la serie: dos equipos distintos no pueden compartir identidad';
      end if;
    end if;
  else
    raise exception 'La decisión no corresponde al tipo de caso';
  end if;

  update public.equipos_revision
  set resuelto_en = now(), decision = p_decision, motivo = trim(p_motivo), resuelto_por = v_quien.autor
  where id = p_caso_id or (p_decision = 'UNIR' and resuelto_en is null
    and tipo <> 'MOVIMIENTO' and v_equipo.id in (equipo_id, otro_equipo_id));
  perform public.fn_evento_registrar(p_clave, 'equipo_revision_resolver', 'equipos_revision', v_resultado::text,
    jsonb_build_object('caso_id', p_caso_id, 'decision', p_decision, 'motivo', trim(p_motivo),
      'equipo_id', v_equipo.id, 'destino_id', v_destino.id, 'centro_anterior_id', v_caso.centro_anterior_id,
      'centro_nuevo_id', v_caso.centro_nuevo_id), 'OFICINA', v_quien.autor);
  return v_resultado;
end;
$function$;



-- ---------------------------------------------------------------------------
-- 7. Entrega con el criterio de custodia (P1 residual del dictamen sobre c7f7b3f, 21/12/2026)
--    En un trabajo del CENTRO, los equipos mantenidos en el cliente también quedan TERMINADO, pero no están en nuestro poder: no se
--    entregan. Solo se entrega lo terminado que sigue bajo custodia del taller (recibido_en), el mismo criterio que el cierre
--    (v_trabajos_progreso.por_entregar), la ubicación y las pantallas. Los trabajos del TALLER, como hasta ahora.
--    · Con selección explícita (p_filas): si alguna fila de un trabajo del centro no está bajo custodia, se rechaza TODA la entrega
--      (P0001 → la cola del móvil lo muestra como rechazo) y no se toca nada.
--    · Sin selección (null = «todo lo entregable»): solo se entregan las filas bajo custodia; si no hay ninguna, se rechaza como siempre.
--    Misma firma, mismos permisos y mismo cuerpo que 20261213050000_justificantes.sql salvo esas dos condiciones.
--    Vuelta: supabase/vueltas/vuelta_20261221110000_recibir_trabajo_en_centro.sql repone la definición de la 20261213050000.
-- ---------------------------------------------------------------------------
create or replace function public.fn_trabajo_entregar(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_filas bigint[] default null,          -- null = todas las filas entregables del trabajo (en uno del centro, las bajo custodia)
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
end $$;
