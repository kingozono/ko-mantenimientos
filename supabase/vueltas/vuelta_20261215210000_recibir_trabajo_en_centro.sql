-- Vuelta atrás de 20261215210000_recibir_trabajo_en_centro.sql (BD-14). No se ejecuta sola: no está en migrations/.
-- SE NIEGA si ya hay equipos recibidos en el taller por un trabajo que se hace en el centro, o transportes de entrada de equipos
-- de esos trabajos: el bloqueo que se repone los dejaría sin sentido. No cambia ni borra datos.
-- Repone fn_trabajo_recibir y fn_transporte_prever a su definición anterior (la de main en b9ee265).
do $$
declare n bigint;
begin
  select count(*) into n from public.transportes t join public.trabajos w on w.id = t.trabajo_id
   where t.sentido = 'ENTRADA' and t.contenido = 'EQUIPOS' and w.donde_se_hace <> 'TALLER';
  if n > 0 then raise exception 'No se puede volver atrás: hay % transportes de entrada de equipos de trabajos del centro', n; end if;
  select count(*) into n from public.eventos e join public.trabajos w on w.id = (e.datos ->> 'trabajo_id')::bigint
   where e.tipo = 'trabajo_recibir' and w.donde_se_hace <> 'TALLER';
  if n > 0 then raise exception 'No se puede volver atrás: hay % recepciones en el taller de equipos de trabajos del centro', n; end if;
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
  if v_trabajo.donde_se_hace <> 'TALLER' then
    raise exception 'El trabajo % se hace en el centro: sus equipos no se reciben en el taller', v_trabajo.id;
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
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, actualizado_por)
    values (v_te.trabajo_id, null, v_n, 'EN_TALLER', v_quien.autor)
    returning id into v_id;
  else
    update public.trabajo_equipos set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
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
  -- D-T2 = B: los equipos de un trabajo que se hace en el centro no entran al taller por ese trabajo.
  if v_contenido = 'EQUIPOS' and p_sentido = 'ENTRADA' and v_trabajo.donde_se_hace <> 'TALLER' then
    raise exception 'El trabajo % se hace en el centro: para traer sus equipos al taller hay que abrir un trabajo de reparación en taller y prever el transporte en ese trabajo', p_trabajo_id;
  end if;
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
