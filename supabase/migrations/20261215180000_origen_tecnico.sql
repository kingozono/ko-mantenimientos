-- Origen de entrada «Lo trae el técnico» (TECNICO). Decisión del administrador (15/12, 09:44): va en una migración aparte de la
-- de transportes (20261215170000), que ya no toca fn_trabajo_recibir.
--
-- Qué hace (dos create or replace, sin tablas ni datos):
--   1. fn_trabajo_recibir: mismo cuerpo que en main; solo se añade TECNICO a los orígenes de entrada válidos
--      (CLIENTE_EN_PERSONA, MENSAJERIA_CLIENTE, RECOGIDA_AGENCIA, TECNICO, OTRO). Misma firma, SECURITY DEFINER, search_path vacío.
--   2. fn_transporte_origen_entrada(medio): la auxiliar interna de la 170000; ahora el medio TECNICO da el origen TECNICO
--      (antes OTRO con la nota «Lo trae el técnico. …»).
-- DEPENDENCIA: necesita la 170000 (la auxiliar vive allí). Orden obligatorio: 170000 y después 180000. Sin la 170000 esta
-- migración se para al principio con un mensaje claro (un create or replace crearía la auxiliar y rompería después la 170000).
-- No se aplica en ningún entorno: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215180000_origen_tecnico.sql (no se ejecuta si ya hay entradas con origen TECNICO).

do $$
begin
  if to_regprocedure('public.fn_transporte_origen_entrada(text)') is null then
    raise exception 'Falta la migración 20261215170000_transportes: aplícala antes que esta';
  end if;
end $$;

create or replace function public.fn_trabajo_recibir(p_clave uuid, p_trabajo_equipo_id bigint, p_cantidad integer, p_origen_entrada text, p_notas text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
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

create or replace function public.fn_transporte_origen_entrada(p_medio text) returns text language sql immutable set search_path = '' as $$
  select case p_medio when 'AGENCIA_NUESTRA' then 'RECOGIDA_AGENCIA' when 'MENSAJERIA_CLIENTE' then 'MENSAJERIA_CLIENTE'
    when 'CLIENTE_EN_PERSONA' then 'CLIENTE_EN_PERSONA' when 'TECNICO' then 'TECNICO' else 'OTRO' end $$;
