-- KO-MTO · Seguimiento de #358 (aviso de estabilización del 13/12). Repositorio público: sin datos.
-- Un trabajo válido sin cantidad prevista (SIN_CANTIDAD) puede no tener filas: el móvil manda la selección vacía
-- (`filas: []`). Con 20261213010000 esa recogida se rechazaba («no queda ninguno de los que vio») aunque antes se
-- registraba con 0 filas. Ahora la selección vacía se registra como siempre si sigue sin haber nada en el cliente;
-- si entretanto aparecieron equipos, fn_movil_enviar ya la deja en conflicto (no coinciden las unidades).
-- El rechazo de la recogida vacía queda solo para cuando el técnico vio equipos y ya no queda ninguno.
--
-- Correspondencia de EQUIPOS, no solo de unidades (aviso de Dot de las 03:01). La selección puede traer, por fila, el
-- equipo que vio el técnico (`equipo`: id o null si era un bloque sin identificar). La recogida coincide solo si:
--   · están las mismas unidades (como antes) y no hay filas ajenas que no viera (como antes);
--   · cada fila vista sigue con el MISMO equipo (o sigue sin identificar) y no ha crecido;
--   · lo que no vio solo son sus propias identificaciones (filas suyas y ya identificadas), nunca un bloque.
-- Al recoger (también al aplicar un conflicto) se toman solo las filas vistas con el mismo equipo y sus propias
-- identificaciones, sin pasar de las unidades vistas. Sin `equipo` en la selección (móvil anterior): como en #365.
-- fn_recogida_seleccion_valida y fn_trabajo_recoger: misma firma y permisos que en 20261213010000.

create or replace function public.fn_recogida_seleccion_valida(p_trabajo_id bigint, p_filas jsonb, p_autor uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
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
    -- Lo que no vio: solo sus propias identificaciones (suyas y con equipo).
    and not exists (
      select 1 from public.trabajo_equipos te
       where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
         and not exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id)
         and (te.actualizado_por is distinct from p_autor or te.equipo_id is null))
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
end $$;
revoke all on function public.fn_recogida_seleccion_valida(bigint, jsonb, uuid) from public, anon, authenticated;


create or replace function public.fn_trabajo_recoger(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_autor uuid default null, p_origen text default 'OFICINA', p_filas jsonb default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
  v_n    integer;
  v_eq   jsonb;
  v_sel  integer;
  v_uds  integer;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return 0;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);
  if p_filas is not null then
    perform public.fn_recogida_seleccion_valida(p_trabajo_id, p_filas, p_autor);   -- valida el formato
    select coalesce(sum((x ->> 'cantidad')::integer), 0) into v_sel from jsonb_array_elements(p_filas) x;
  end if;

  with candidatas as (
    select te.id, te.cantidad, te.equipo_id, te.actualizado_por,
           exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id) as vista
      from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
  ), elegidas as (
    select c.id from (
      select c.id, c.cantidad, sum(c.cantidad) over (order by c.vista desc, c.id) as acumulado
        from candidatas c
       where p_filas is not null
         -- Vista y con el mismo equipo (si la selección lo dice), o identificación propia (suya y con equipo).
         and ((c.vista and not exists (select 1 from jsonb_array_elements(p_filas) x
                                        where (x ->> 'fila')::bigint = c.id and x ? 'equipo'
                                          and c.equipo_id is distinct from (x ->> 'equipo')::bigint))
              or (not c.vista and c.equipo_id is not null and c.actualizado_por is not distinct from p_autor))
    ) c where c.acumulado <= v_sel
  ), movidas as (
    update public.trabajo_equipos te
       set situacion = 'RECOGIDO', actualizado_por = p_autor, actualizado_en = now()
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
    p_origen, p_autor);
  return v_n;
end $$;
revoke all on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text, jsonb) from public, anon;
