-- KO-MTO · Seguimiento de #358 (aviso de estabilización del 13/12). Repositorio público: sin datos.
-- Un trabajo válido sin cantidad prevista (SIN_CANTIDAD) puede no tener filas: el móvil manda la selección vacía
-- (`filas: []`). Con 20261213010000 esa recogida se rechazaba («no queda ninguno de los que vio») aunque antes se
-- registraba con 0 filas. Ahora la selección vacía se registra como siempre si sigue sin haber nada en el cliente;
-- si entretanto aparecieron equipos, fn_movil_enviar ya la deja en conflicto (no coinciden las unidades).
-- El rechazo de la recogida vacía queda solo para cuando el técnico vio equipos y ya no queda ninguno.
-- fn_trabajo_recoger: copia de 20261213010000 con ese único cambio (misma firma y permisos).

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
    select te.id, te.cantidad,
           exists (select 1 from jsonb_array_elements(p_filas) x where (x ->> 'fila')::bigint = te.id) as vista
      from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE'
  ), elegidas as (
    select c.id from (
      select c.id, c.cantidad, sum(c.cantidad) over (order by c.vista desc, c.id) as acumulado
        from candidatas c
       where p_filas is not null
         and (c.vista or exists (select 1 from public.trabajo_equipos te
                                  where te.id = c.id and te.actualizado_por is not distinct from p_autor))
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
