-- SEG · seguimiento de #432 (parte sin decisión): fn_trabajo_recoger y fn_recogida_seleccion_valida toman el actor de la base,
-- no de p_autor del cliente. Actor = komto.autor_aplicado si está (el técnico original al aplicar un conflicto, como ya hace el
-- disparador sellar_autor); si no, fn_autor_rol(p_autor), que con sesión devuelve auth.uid() y sin sesión p_autor.
-- Antes, p_autor decidía qué identificaciones eran «propias» al elegir qué filas se recogen; un técnico podía pasar el uuid de otro.
-- Cambia solo el actor; la lógica de selección no. Misma firma; create or replace conserva SECURITY DEFINER, search_path y permisos.
-- Efecto sin sesión: un p_autor sin perfil activo ahora da «Usuario sin perfil activo», como el resto de operaciones del móvil.
-- No decide ninguna de las 6 decisiones abiertas de #432. Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215160000_recoger_actor_sesion.sql (repone los dos cuerpos de 20261213015000).

CREATE OR REPLACE FUNCTION public.fn_recogida_seleccion_valida(p_trabajo_id bigint, p_filas jsonb, p_autor uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- Mismo actor que en fn_trabajo_recoger: la sesión (o el técnico original al aplicar un conflicto), no p_autor del cliente.
  v_actor uuid := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid,
                           (select q.autor from public.fn_autor_rol(p_autor) q));
begin
  if p_filas is null or jsonb_typeof(p_filas) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_filas) x
                where jsonb_typeof(x) <> 'object' or jsonb_typeof(x -> 'fila') <> 'number' or jsonb_typeof(x -> 'cantidad') <> 'number'
                   or (x ->> 'cantidad')::numeric < 1
                   or (x ? 'equipo' and jsonb_typeof(x -> 'equipo') not in ('number', 'null'))) then
    raise exception 'La recogida trae una selección de equipos que no se entiende';
  end if;
  return
    -- Mismas unidades.
    (select coalesce(sum((x ->> 'cantidad')::integer), 0) from jsonb_array_elements(p_filas) x)
      = (select coalesce(sum(te.cantidad), 0) from public.trabajo_equipos te
          where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE')
    -- Lo que no vio: solo sus propias identificaciones (suyas, con equipo) que SALEN de un bloque que vio.
    and not exists (
      select 1 from public.trabajo_equipos te
       where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
         and not exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id)
         and (te.actualizado_por is distinct from v_actor or te.equipo_id is null
              or te.origen_fila is null
              or not exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.origen_fila)))
    -- Bloque a bloque: lo que queda de cada fila vista en el cliente + lo identificado desde ella DESPUÉS de verla
    -- (las identificaciones que ya estaban en la selección son filas vistas y no se suman) = lo que vio.
    and not exists (
      select 1 from jsonb_array_elements(p_filas) x
       where (x ->> 'cantidad')::integer <>
             coalesce((select te.cantidad from public.trabajo_equipos te
                        where te.id = (x ->> 'fila')::bigint and te.trabajo_id = p_trabajo_id and not te.anulado
                          and te.situacion = 'EN_CLIENTE'), 0)
             + coalesce((select sum(h.cantidad) from public.trabajo_equipos h
                          where h.trabajo_id = p_trabajo_id and not h.anulado and h.situacion = 'EN_CLIENTE'
                            and h.origen_fila = (x ->> 'fila')::bigint and h.actualizado_por is not distinct from v_actor
                            and h.equipo_id is not null
                            -- Una identificación que ya estaba en la selección se cuenta como fila vista, no otra vez.
                            and not exists (select 1 from jsonb_array_elements(p_filas) y where (y ->> 'fila')::bigint = h.id)), 0))
    -- Cada fila vista que sigue en el cliente: mismo equipo (si la selección lo dice) y no ha crecido.
    and not exists (
      select 1 from jsonb_array_elements(p_filas) x
        join public.trabajo_equipos te on te.id = (x ->> 'fila')::bigint
       where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
         and (te.cantidad > (x ->> 'cantidad')::integer
              or (x ? 'equipo' and te.equipo_id is distinct from (x ->> 'equipo')::bigint)))
    -- Un equipo identificado que se vio tiene que seguir en el cliente (las identificaciones propias solo parten bloques).
    and not exists (
      select 1 from jsonb_array_elements(p_filas) x
       where x ? 'equipo' and jsonb_typeof(x -> 'equipo') = 'number'
         and not exists (select 1 from public.trabajo_equipos te
                          where te.id = (x ->> 'fila')::bigint and te.trabajo_id = p_trabajo_id and not te.anulado
                            and te.situacion = 'EN_CLIENTE' and te.equipo_id = (x ->> 'equipo')::bigint));
end $function$;

CREATE OR REPLACE FUNCTION public.fn_trabajo_recoger(p_clave uuid, p_trabajo_id bigint, p_fecha date, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_filas jsonb DEFAULT NULL::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text;
  v_n    integer;
  v_eq   jsonb;
  v_sel  integer;
  v_uds  integer;
  v_quien record;
  v_actor uuid;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return 0;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);
  -- Quién actúa: lo que dice la base, no lo que dice el cliente. Con sesión manda auth.uid() (fn_autor_rol); al aplicar un
  -- conflicto, el técnico original (komto.autor_aplicado, igual que el disparador sellar_autor); sin sesión, p_autor.
  select * into v_quien from public.fn_autor_rol(p_autor);
  v_actor := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, v_quien.autor);
  if p_filas is not null then
    perform public.fn_recogida_seleccion_valida(p_trabajo_id, p_filas, v_actor);   -- valida el formato
    select coalesce(sum((x ->> 'cantidad')::integer), 0) into v_sel from jsonb_array_elements(p_filas) x;
  end if;

  with candidatas as (
    select te.id, te.cantidad, te.equipo_id, te.actualizado_por, te.origen_fila,
           exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id) as vista
      from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
  ), origenes as (
    -- Por cada fila vista (dictamen R13 sobre 2478a0a): lo que vio, lo que queda de ella en el cliente con el mismo
    -- equipo y lo que el técnico identificó desde ella después de verla. Si suman MÁS de lo que vio (la fila creció,
    -- p. ej. un bloque ampliado en la misma fila), no se puede separar con certeza lo añadido: ni la fila ni sus
    -- identificaciones se recogen (siguen en el cliente; nada se reparte por aproximación).
    select (x ->> 'fila')::bigint as fila, (x ->> 'cantidad')::integer as vista_cant,
           coalesce((select c.cantidad from candidatas c
                      where c.id = (x ->> 'fila')::bigint
                        and not (x ? 'equipo' and c.equipo_id is distinct from (x ->> 'equipo')::bigint)), 0)
           + coalesce((select sum(c.cantidad) from candidatas c
                        where not c.vista and c.origen_fila = (x ->> 'fila')::bigint and c.equipo_id is not null
                          and c.actualizado_por is not distinct from v_actor), 0) as ahora
      from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) x
  ), elegidas as (
    select c.id from (
      select c.id, c.cantidad, sum(c.cantidad) over (order by c.vista desc, c.id) as acumulado
        from candidatas c
       where p_filas is not null
         -- Vista y con el mismo equipo (si la selección lo dice), o identificación propia (suya y con equipo),
         -- y siempre que su fila de origen no tenga más unidades de las que vio el técnico.
         and ((c.vista and not exists (select 1 from jsonb_array_elements(p_filas) x
                                        where (x ->> 'fila')::bigint = c.id and x ? 'equipo'
                                          and c.equipo_id is distinct from (x ->> 'equipo')::bigint)
                       and exists (select 1 from origenes o where o.fila = c.id and o.ahora <= o.vista_cant))
              or (not c.vista and c.equipo_id is not null and c.actualizado_por is not distinct from v_actor
                  and c.origen_fila is not null
                  and exists (select 1 from origenes o where o.fila = c.origen_fila and o.ahora <= o.vista_cant)))
    ) c where c.acumulado <= v_sel
  ), movidas as (
    update public.trabajo_equipos te
       set situacion = 'RECOGIDO', actualizado_por = v_actor, actualizado_en = now()
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
       and (p_filas is null or te.id in (select id from elegidas))
    returning te.id, te.equipo_id, te.cantidad)
  select count(*)::integer,
         coalesce(jsonb_agg(jsonb_build_object('fila', m.id, 'equipo_id', m.equipo_id, 'cantidad', m.cantidad) order by m.id), '[]'::jsonb),
         coalesce(sum(m.cantidad), 0)::integer
    into v_n, v_eq, v_uds
    from movidas m;

  -- Solo si el técnico vio equipos (selección con unidades) y ya no queda ninguno: no se registra una recogida vacía.
  -- Con la selección vacía (trabajo sin cantidad prevista y sin filas) se registra como siempre, con 0 filas.
  if p_filas is not null and v_sel > 0 and v_uds = 0 then
    raise exception 'No queda en el cliente ninguno de los equipos que vio el técnico: no se ha recogido nada';
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_recoger', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('fecha', p_fecha, 'filas', v_n, 'equipos', v_eq)
      || case when p_filas is null then '{}'::jsonb
              else jsonb_build_object('seleccion', p_filas, 'omitidas', v_sel - v_uds) end,
    p_origen, v_actor);
  return v_n;
end $function$;
