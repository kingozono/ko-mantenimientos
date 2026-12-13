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
-- identificaciones, sin pasar de las unidades vistas ni, fila a fila, de lo que se vio de cada una (si una fila creció
-- no se recoge: lo añadido no se puede separar con certeza). Sin `equipo` en la selección (móvil anterior): como en #365.
-- fn_recogida_seleccion_valida y fn_trabajo_recoger: misma firma y permisos que en 20261213010000.

-- ===== Procedencia de las identificaciones (P0 de Astra sobre 4d658c1) =====
-- Al identificar, la fila nueva (con equipo) sale de un bloque sin identificar del mismo trabajo. Se guarda de qué
-- bloque salió (origen_fila), sin tocar fn_trabajo_identificar: un disparador apunta el bloque que pierde una unidad y
-- el siguiente alta de una fila con equipo del mismo trabajo, en la MISMA sentencia, lo recoge. Cualquier otra alta lo
-- borra. Las filas anteriores a esta migración no tienen procedencia (null): no se da por buena ninguna.
alter table public.trabajo_equipos add column origen_fila bigint references public.trabajo_equipos (id);
comment on column public.trabajo_equipos.origen_fila is
  'Bloque sin identificar del que salió esta fila al identificar un equipo (#358). Null: sin procedencia conocida.';
create index trabajo_equipos_origen_fila_idx on public.trabajo_equipos (origen_fila);

create function public.fn_trabajo_equipos_origen_marcar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Un bloque sin identificar que pierde unidades (o se anula) en esta sentencia.
  if old.equipo_id is null and not old.anulado and (new.anulado or new.cantidad < old.cantidad) then
    perform set_config('komto.bloque_origen', old.id::text || '|' || old.trabajo_id::text || '|' || statement_timestamp()::text, true);
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajo_equipos_origen_marcar() from public, anon, authenticated;
create trigger trabajo_equipos_origen_marcar before update of cantidad, anulado on public.trabajo_equipos
  for each row execute function public.fn_trabajo_equipos_origen_marcar();

create function public.fn_trabajo_equipos_origen_poner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v text[] := string_to_array(coalesce(current_setting('komto.bloque_origen', true), ''), '|');
begin
  if new.equipo_id is not null and new.origen_fila is null and cardinality(v) = 3
     and v[2] = new.trabajo_id::text and v[3] = statement_timestamp()::text then
    new.origen_fila := v[1]::bigint;
  end if;
  perform set_config('komto.bloque_origen', '', true);   -- se usa una sola vez
  return new;
end $$;
revoke all on function public.fn_trabajo_equipos_origen_poner() from public, anon, authenticated;
create trigger trabajo_equipos_origen_poner before insert on public.trabajo_equipos
  for each row execute function public.fn_trabajo_equipos_origen_poner();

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
    -- Lo que no vio: solo sus propias identificaciones (suyas, con equipo) que SALEN de un bloque que vio.
    and not exists (
      select 1 from public.trabajo_equipos te
       where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
         and not exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id)
         and (te.actualizado_por is distinct from p_autor or te.equipo_id is null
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
                            and h.origen_fila = (x ->> 'fila')::bigint and h.actualizado_por is not distinct from p_autor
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
                          and c.actualizado_por is not distinct from p_autor), 0) as ahora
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
              or (not c.vista and c.equipo_id is not null and c.actualizado_por is not distinct from p_autor
                  and c.origen_fila is not null
                  and exists (select 1 from origenes o where o.fila = c.origen_fila and o.ahora <= o.vista_cant)))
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
